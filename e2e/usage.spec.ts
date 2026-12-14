import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { helpers, miradorDir, startHostWithThisPlugin, type TestHost } from "./mirador.ts";

type FakeClaudeApiModule = typeof import("../../visualized-claude-sessions/e2e/fake-claude-api.ts");

let host: TestHost;
let promptsFile: string;
const PROFILE = "Work";

test.beforeAll(async () => {
  ({ host, promptsFile } = await startHostWithThisPlugin());
});
test.afterAll(async () => {
  await host?.stop();
  await host?.cleanUp();
});

/** Runs a plugin slash command from the composer, as the user would, and returns where its reply shows. */
async function runPluginCommand(page: Page, command: string) {
  const composer = page.locator(".composer:visible textarea");
  await composer.fill(command);
  await composer.press("Enter");
  await expect(composer, "a command without arguments runs at once").toHaveValue("");
  return page.locator(".plugin-command-reply:visible");
}

const canvasView = (page: Page) => page.frameLocator(".canvas-panel:visible .canvas-body > .canvas-frame.plugin iframe");
const windowView = (page: Page) => page.frameLocator(".item-window .canvas-frame.plugin iframe");

test("heavy context advice, /usage:usage_inspect drill-down, Compact now, and the Usage dashboard window", async ({ page }) => {
  await helpers().signIn(page, host);
  await helpers().addWorkspace(page, host.projectDir);
  const editor = await helpers().createProfile(page, PROFILE, "", "", "opencode");
  await editor.getByRole("button", { name: "Close" }).click();
  await page.getByLabel("Agent", { exact: true }).selectOption({ label: `${PROFILE} · opencode` });
  const conversationId = await helpers().startConversation(page, { withModels: false });
  const statusline = page.getByRole("region", { name: "Statusline" });
  const advice = "Each model request re-reads about 150K tokens of context. Compacted to about 30K, its turns would have cost about 49% less.";

  await test.step("a turn of about 31 requests that each re-read 150K tokens triggers calibrated meter advice", async () => {
    await helpers().sendMessage(page, `WRITE ${JSON.stringify([{ usage: "150000 200000" }, { tokens: "1000 20000 4500000 150000" }])}`);
    await helpers().waitForTurnToEnd(page);
    await expect(statusline.getByRole("button", { name: "Context 75% used" })).toHaveAttribute("data-hint", new RegExp(`\\n\\n${advice.replaceAll(".", "\\.")}`));
  });

  await test.step("the command and the agent's tool report it, with what the plugin couldn't find", async () => {
    const reply = await runPluginCommand(page, "/usage:usage_advice");
    await expect(reply).toContainText("Worth changing:\n- Each model request re-reads about 150K tokens of context.");
    await expect(reply).toContainText("over about 31 model requests.");
    await expect(reply).toContainText("Fine as it is:\n- Cache written again after breaks (this profile, last 7 days): 0 times, under 5.");
    await expect(reply).toContainText("Prompt cache lifetime (this profile, last 7 days): 1 measured turn, under 20.");
    await expect(reply).toContainText("Not measured:\n- Plan-limit pace: not measured for this profile, as its agent reports no plan usage limits.");
    await reply.getByRole("button", { name: "Dismiss" }).click();
    expect(readFileSync(promptsFile, "utf8"), "the agent heard nothing of the command").not.toContain("usage_advice");
    const asAgent = await helpers().callCanvasTool(host, conversationId, "use_tool", { tool: "usage_advice", input: {} });
    expect(asAgent, "an on-demand tool runs through use_tool").toContain("Worth changing:\n- Each model request re-reads about 150K tokens of context.");
  });

  await test.step("/usage:usage_inspect publishes a visual per-conversation breakdown on the canvas", async () => {
    const reply = await runPluginCommand(page, "/usage:usage_inspect");
    await expect(reply).toContainText("Opened usage breakdown");
    await reply.getByRole("button", { name: "Dismiss" }).click();

    const view = canvasView(page);
    await expect(view.locator("h1")).toBeVisible();
    await expect(view.locator("body")).toContainText("Context growth across turns");
    await expect(view.locator("body")).toContainText("150K (75%)");
    await expect(view.locator("body")).toContainText("Heavy context (150K)");
    await expect(view.locator("body")).toContainText("Turn-by-turn breakdown");
    await expect(view.getByRole("button", { name: "Compact now" })).toBeVisible();
  });

  await test.step("the Usage dashboard window shows Overview, Worth a look, conversation drill-down and Insights (usage_stats)", async () => {
    const opened = page.context().waitForEvent("page");
    await page.getByRole("button", { name: /^Conversations and actions/ }).click();
    const palette = page.getByLabel("Search conversations and actions");
    await expect(palette).toBeVisible();
    await palette.fill("Open the Usage window");
    await palette.press("Enter");

    const usageWindow = await opened;
    await usageWindow.bringToFront();
    const view = windowView(usageWindow);
    await expect(view.locator("h1")).toHaveText("Usage", { timeout: 15_000 });
    await expect(view.locator("body")).toContainText("Worth a look");
    await expect(view.locator("body")).toContainText("Heavy context (150K)");
    await expect(view.locator("body")).toContainText("By profile");
    await expect(view.locator("body")).toContainText(PROFILE);
    await expect(view.locator("body")).toContainText("Top conversations");

    // Drill down from a Worth a look card, return, then drill down from the Top conversations table
    await view.getByRole("button", { name: "Inspect →" }).click();
    await expect(view.locator("body")).toContainText("Context growth across turns");
    await view.getByRole("button", { name: "← Back to overview" }).click();
    await expect(view.locator("h1")).toHaveText("Usage");

    await view.locator("tbody tr.opens").first().click();
    await expect(view.locator("body")).toContainText("Context growth across turns");
    await view.getByRole("button", { name: "← Back to overview" }).click();
    await expect(view.locator("h1")).toHaveText("Usage");

    // Month to date counts this month's turns, and Insights asks usage_stats for the same period below
    const monthToDate = view.getByRole("button", { name: "MTD" });
    await monthToDate.click();
    await expect(monthToDate).toHaveAttribute("aria-pressed", "true");
    await expect(view.locator("body")).toContainText("Daily activity (month to date)");
    await expect(view.locator("tbody tr.opens")).not.toHaveCount(0);

    // Switch to Insights tab (visual usage_stats)
    await view.getByRole("button", { name: "Insights" }).click();
    await expect(view.locator("body")).toContainText("Turns & chats", { timeout: 15_000 });
    await expect(view.locator(".problem")).toHaveCount(0);
    await expect(view.locator("body")).toContainText("Tools health");
    await expect(view.locator("body")).toContainText("Repeated permission prompts");
    await view.getByLabel("Compare with previous period").check();
    await expect(view.locator("body")).toContainText("Turns & chats", { timeout: 15_000 });
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const firstOfMonth = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, "0")}-01 00:00`;
    await expect(view.locator(".compared-with"), "month to date compares with the same length just before the 1st").toContainText(
      `→ ${firstOfMonth}, the same length of time just before ${firstOfMonth}.`,
    );

    await usageWindow.close();
  });

  await test.step("Compact now on the meter compacts the conversation, and the advice goes", async () => {
    await statusline.getByRole("button", { name: "Context 75% used" }).click();
    const popover = page.getByRole("dialog", { name: "Context advice" });
    await expect(popover.locator("p")).toHaveText([`Usage ${advice}`]);
    await popover.getByRole("button", { name: "Compact now" }).click();
    await expect(page.locator(".timeline:visible .message.user").last()).toHaveText("/compact");
    await helpers().waitForTurnToEnd(page);
    await expect(statusline.getByLabel("Context 10% used")).not.toHaveAttribute("data-hint", /re-reads/);
    await expect(statusline.getByRole("button", { name: /^Context/ })).toHaveCount(0);
    const reply = await runPluginCommand(page, "/usage:usage_advice");
    await expect(reply).toContainText("Nothing worth changing.");
    await expect(reply).toContainText("- Heavy context (this conversation): the context is 20K tokens, under 100K.");
  });
});

test("a Claude Code profile's model requests, read from Claude Code's transcripts, go into the report's comparison of cache lifetimes", async ({ page }) => {
  const { FakeClaudeApi, subscriptionEnvironment } = (await import(join(miradorDir, "e2e", "fake-claude-api.ts"))) as FakeClaudeApiModule;
  const api = new FakeClaudeApi();
  api.limited = false;
  api.cacheWritten = "ephemeral_1h_input_tokens";
  await api.start();
  try {
    await helpers().signInWithWorkspace(page, host);
    const editor = await helpers().createProfile(page, "Subscription", subscriptionEnvironment(api));
    await editor.getByRole("button", { name: "Close" }).click();
    await page.getByLabel("Agent", { exact: true }).selectOption({ label: "Subscription · Claude Code" });
    await helpers().startConversation(page);
    await helpers().sendMessage(page, "hello");
    await helpers().waitForTurnToEnd(page);

    const reply = await runPluginCommand(page, "/usage:usage_advice");
    await expect(reply).toContainText(/- Prompt cache lifetime \(this profile, last 7 days\): \d+ model requests?, under 100\./);
    await expect(reply).not.toContainText("Prompt cache lifetime: not compared");
  } finally {
    api.stop();
  }
});
