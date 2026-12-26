import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

// Handwritten examples in an isolated workspace. No request may reach a provider.
const url = (process.env.ANICCA_QA_URL || "http://127.0.0.1:3738") + "/dialogue";
const out = process.env.ANICCA_QA_OUTPUT || "/tmp/anicca-windows-" + Date.now();
await mkdir(out, { recursive: true });
const root = { id: "root", kind: "user", text: "一次次说「都可以」，最后的生活是谁选的？",
  parents: [], children: [], createdAt: "2026-12-12T08:00:00Z", meta: { label: "谁选的生活" } };
const fixture = { schemaVersion: "anicca-workspace-v2", workspaceSessionId: "window-study", focusedNodeId: "root",
  graph: { version: "anicca-dialectic-v2", entryIds: ["root"], nodes: { root }, edges: {} } };
const blind = [
  ["让出的下一次", "如果对方渐渐不再问我，「都可以」让出去的就不只是眼前这一次。每次我都还可以改口，可是下一次，轮到我开口的机会也许已经少了。"],
  ["还会不会问", "这要假定，对方会把一次应允听成往后都不必再问。假如每一次仍认真问我，那么说了多少次「都可以」，也不能证明我已失去选择。"]
];
const hidden = [
  ["未说的偏好", "假如心里一直有偏好，我说「都可以」，也许只是愿意让另一个人挑。那份没有说出的偏好，仍在决定我愿意让出什么。"],
  ["对方听见什么", "但只有我知道的偏好，不能替对方划出这次应允的边界。我可以每次只让出一个决定，对方却未必听得出那个「只」。"]
];
const conclusion = "一次次让出答案，和让出下一次被问的机会，是两件事。";
const synthesis = { label: "下一次还问吗", stance: "合", summary: conclusion,
  text: "「都可以」里没有写着「只限这次」。" + conclusion + "说话的人可以一直只答眼前这一回。要看这句话有没有替往后也作了主，得看下一次选择来时，问题还会不会回到他面前。" };
const pair = ([a, b]) => ({
  thesis: { label: a[0], text: a[1], stance: "正", summary: a[1] },
  antithesis: { label: b[0], text: b[1], stance: "反", summary: b[1],
    readingEvidence: { first: a[1].split("。")[0] + "。", second: b[1].split("。")[0] + "。", consequence: b[1].split("。")[1] + "。" } }
});

const browser = await chromium.launch({ args: ["--disable-gpu", "--disable-webgl"] });
try {
  for (const width of [390, 320, 1440]) {
    const viewport = { width, height: width === 320 ? 568 : width === 390 ? 844 : 900 };
    const ctx = await browser.newContext({ viewport, hasTouch: width < 500, isMobile: width < 500, reducedMotion: "reduce" });
    await ctx.addInitScript(data => {
      if (!localStorage.getItem("anicca_workspace_active_v1")) localStorage.setItem("anicca_workspace_v2", JSON.stringify(data));
    }, fixture);
    const page = await ctx.newPage(), calls = [], errors = [], warnings = [];
    page.setDefaultTimeout(30000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", msg => {
      if (msg.type() === "error") errors.push(msg.text());
      if (msg.type() === "warning") warnings.push(msg.text().slice(0, 100));
    });
    await page.route("**/api/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (!path.endsWith("/branches") && !path.endsWith("/synthesis")) {
        errors.push(path);
        return route.abort();
      }
      const body = route.request().postDataJSON();
      calls.push(body);
      const result = path.endsWith("/branches") ? pair(calls.length === 1 ? blind : hidden)
        : { synthesis: { ...synthesis, readingEvidence: { first: body.sources[0].text.split("。")[0] + "。",
          second: body.sources[1].text.split("。")[0] + "。", consequence: conclusion } } };
      return route.fulfill({ json: { requestId: body.requestId, ...result } });
    });
    const panel = page.getByTestId("dialogue-panel");
    const button = name => page.getByRole("button", { name, exact: typeof name === "string" });
    const label = text => panel.getByText(text, { exact: true });
    const shot = async name => {
      await page.waitForTimeout(400);
      assert(await panel.evaluate(e => e.scrollWidth <= e.clientWidth + 1));
      await page.screenshot({ path: out + "/" + name + "-" + width + ".png", timeout: 60000 });
    };
    const clickWindow = async region => {
      await panel.locator("summary").filter({ hasText: "乔哈里视窗" }).click();
      await button(region).click();
      await button("长远").click();
      if (!calls.length) {
        await panel.getByText(/假如别人看出了一种反复/).waitFor();
        await shot("choose");
      }
      await button("从这里推演正反").click();
    };
    try {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      assert.equal(page.url(), url);
      assert.match(await page.title(), /Anicca/);
      await button("舞台文字").click();
      await page.getByTestId("dialogue-stage-node-root").click();
      await clickWindow(/^盲区/);
      await button(/^阅读正「让出的下一次/).click();
      await label("正反的分歧").click();
      await shot("premise");
      await panel.locator("summary").filter({ hasText: "乔哈里视窗" }).click();
      await button("回到「谁选的生活」换窗").click();
      await clickWindow(/^隐藏区/);
      await button(/^阅读反「对方听见什么/).click();
      await button("组合").click();
      await label("同一母题 · 其他视窗").waitFor();
      await shot("pair");
      await button(/让出的下一次 · 盲区 · 长远/).click();
      await button("阅读全文").waitFor();
      assert.equal(calls.length, 3);
      assert.deepEqual(calls[0].perspective.focus, { "johari-self": -1, "johari-others": 1, horizon: 1 });
      assert.deepEqual(calls[1].perspective.focus, { "johari-self": 1, "johari-others": -1, horizon: 1 });
      assert.deepEqual(calls[2].perspective.focus, { horizon: 1 });
      assert.equal(calls[2].sources.find(item => item.stance === "正").viewpoint.focus["johari-self"], -1);
      assert.equal(calls[2].sources.find(item => item.stance === "反").viewpoint.focus["johari-self"], 1);
      await button("阅读全文").click();
      await label("合流前后").waitFor();
      await page.reload({ waitUntil: "domcontentloaded" });
      await label("合流前后").or(button("阅读全文")).first().waitFor();
      if (!(await label("合流前后").isVisible())) await button("阅读全文").click();
      await label("合流前后").click();
      const quotes = panel.locator("details").filter({ hasText: "合流前后" }).locator("blockquote");
      assert.deepEqual(await quotes.allTextContents(), [blind[0][1].split("。")[0] + "。", hidden[1][1].split("。")[0] + "。", conclusion]);
      await label("合流前后").evaluate(element => element.scrollIntoView({ block: "start" }));
      await shot("reading");
      await button("推演正反").click();
      await button(/^阅读正「未说的偏好/).waitFor();
      assert.equal(calls.length, 4);
      assert.deepEqual(calls[3].perspective.focus, { horizon: 1 });
      assert.equal(calls[3].userText, synthesis.text);
      assert.equal(await page.locator("nextjs-portal,#webpack-dev-server-client-overlay").count(), 0);
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ url, viewport, calls: calls.length, errors, warnings: [...new Set(warnings)].slice(0, 4) }));
    } catch (error) {
      await page.screenshot({ path: out + "/error.png" });
      console.log((await page.locator("body").innerText()).slice(-440), errors.slice(0, 2));
      throw error;
    } finally { await ctx.close(); }
  }
} finally { await browser.close(); }
