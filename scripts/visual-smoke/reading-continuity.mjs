import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { thoughtFlowFixture, thoughtFlowResponseFor } from "./thought-flow.mjs";
import { waitForSeedLayout } from "./seeds.mjs";

const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function state(page) {
  return page.evaluate(() => {
    const panel = document.querySelector('[data-testid="dialogue-panel"]');
    const back = document.querySelector('button[aria-label="返回种子，收起阅读"]');
    const rect = back?.getBoundingClientRect(), focus = document.activeElement;
    const hit = rect ? document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) : null;
    return { url: location.href, title: document.title, reading: document.querySelector('#dialogue-reading-drawer')?.dataset.open === "true",
      heading: document.querySelector("#conversation-panel-heading")?.textContent, scrollTop: panel?.scrollTop,
      focus: { tag: focus?.tagName, id: focus?.id, text: focus?.textContent?.trim().slice(0, 80) },
      draft: document.querySelector("#dialogue-input")?.value,
      workspaceId: localStorage.getItem("anicca_workspace_active_v1"),
      workspaceTitle: document.querySelector('[data-testid="dialogue-workspace-bar"] strong')?.textContent,
      rename: document.querySelector('input[aria-label="工作区名称"]')?.value,
      arrival: Boolean(document.querySelector('button[aria-label="阅读新回应"]')),
      back: rect ? { top: rect.top, bottom: rect.bottom, height: rect.height,
        visible: rect.top >= 0 && rect.bottom <= visualViewport.height, hittable: hit === back || back.contains(hit) } : null };
  });
}

async function anchor(page, offset) {
  return page.evaluate(wanted => {
    const panel = document.querySelector('[data-testid="dialogue-panel"]'), box = panel.getBoundingClientRect();
    const points = [];
    for (const passage of panel.querySelectorAll("[data-seed-passage] [data-passage-start]")) {
      const start = Number(passage.dataset.passageStart), walker = document.createTreeWalker(passage, NodeFilter.SHOW_TEXT);
      let node, position = start;
      while ((node = walker.nextNode())) {
        const text = node.textContent || "";
        for (let index = 0; index < text.length; index++) {
          if (wanted !== null && position + index !== wanted) continue;
          const range = document.createRange(); range.setStart(node, index); range.setEnd(node, index + 1);
          const r = range.getBoundingClientRect();
          if (wanted !== null) return { offset: wanted, top: r.top - box.top };
          if (r.bottom >= box.top + 24 && r.top < box.bottom && r.height) {
            points.push({ offset: position + index, top: r.top - box.top }); break;
          }
        }
        position += text.length;
        if (points.length) break;
      }
      if (points.length) break;
    }
    return points[0] || null;
  }, offset ?? null);
}

async function settleScroll(page) {
  await page.evaluate(() => new Promise(resolve => {
    const panel = document.querySelector('[data-testid="dialogue-panel"]');
    let previous = panel.scrollTop, stable = 0, frames = 0;
    const check = () => {
      stable = Math.abs(panel.scrollTop - previous) < .5 ? stable + 1 : 0;
      previous = panel.scrollTop;
      if (stable >= 8 || ++frames >= 150) resolve(); else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  }));
}

/** Controlled responses verify attention and workspace ownership, with no provider calls. */
export async function runReadingContinuity(browser, { baseUrl, outputDir, setActivePage }) {
  // CPU-rendered CI runs each long workspace journey separately from ordinary reading.
  // Unfiltered runs still exercise every viewport in one browser.
  const part = process.env.DIALOGUE_SMOKE_READING_PART || "all";
  assert(["all", "desktop", "mobile", "ordinary"].includes(part), "Unknown reading test group");
  const results = []; await mkdir(outputDir, { recursive: true });
  try {
    for (const spec of [{ name: "desktop", width: 1440, height: 900, touch: false },
      { name: "mobile", width: 390, height: 844, touch: true }]) {
      if (part !== "all" && part !== spec.name) continue;
      const context = await browser.newContext({ viewport: { width: spec.width, height: spec.height }, hasTouch: spec.touch, isMobile: spec.touch });
      await context.addInitScript(fixture => {
        localStorage.setItem("anicca.dialogue.stageText.v1", "on");
        if (!localStorage.getItem("anicca_workspace_active_v1")) localStorage.setItem("anicca_workspace_v2", JSON.stringify(fixture));
        localStorage.setItem("anicca:seed-guide:v1", "done");
      }, thoughtFlowFixture);
      const page = await context.newPage(); setActivePage(page);
      const result = { name: spec.name, passed: false, states: [], calls: [], errors: [] }; results.push(result);
      page.on("pageerror", error => result.errors.push(error.message));
      let release, held;
      await page.route("**/api/inquiry", async route => {
        const body = route.request().postDataJSON(); result.calls.push({ requestId: body.requestId, controlled: true });
        await held;
        await route.fulfill({ json: thoughtFlowResponseFor("/api/inquiry", body, result.calls.length) });
      });
      const note = async (name, screenshot = false) => {
        await frame(page); const value = { name, ...await state(page) }; result.states.push(value);
        if (screenshot) await page.screenshot({ path: path.join(outputDir, `reading-${spec.name}-${name}.png`) });
        return value;
      };
      const close = async () => {
        const back = page.getByRole("button", { name: "返回种子，收起阅读", exact: true });
        if (await back.isVisible()) await back.click();
        await page.locator("#dialogue-reading-drawer").waitFor({ state: "hidden" });
      };
      const open = async () => {
        await close(); await waitForSeedLayout(page);
        const root = page.getByTestId("dialogue-stage-node-root");
        if (!await root.count()) {
          await page.getByRole("button", { name: "演化全景", exact: true }).click();
          const overview = page.getByTestId("evolution-overview");
          const text = thoughtFlowFixture.graph.nodes.root.text.slice(0, 18);
          await overview.getByRole("textbox", { name: "搜索想法或极性" }).fill(text);
          await overview.getByRole("button").filter({ hasText: text }).click();
          await overview.getByRole("button", { name: "进入种子", exact: true }).click();
        } else {
          const caption = root.locator("[data-seed-caption]");
          // Compact stages intentionally omit a distant ancestor's caption.
          if (spec.touch && await root.getAttribute("data-ordinary-tier") === "distant") {
            assert(!await caption.isVisible());
            await root.tap();
          } else await caption.click();
        }
        await page.waitForFunction(() => document.querySelector('#dialogue-reading-drawer[data-open="true"]')
          && getComputedStyle(document.querySelector("#dialogue-reading-drawer")).opacity === "1");
      };
      const moreAction = async name => {
        await page.getByRole("button", { name: "更多", exact: true }).click();
        await page.getByRole("button", { name, exact: true }).click();
      };
      try {
        const response = await page.goto(baseUrl, { waitUntil: "networkidle" });
        assert.equal(response.status(), 200); assert(await page.title());
        for (const action of ["idle", "programmatic", "scroll", "keyboard", "edit"]) {
          await open();
          await page.getByRole("button", { name: "选句追问或批注", exact: true }).click();
          await page.getByLabel("选择要追问或批注的原句").getByRole("button").nth(1).click();
          await page.getByRole("button", { name: "追问前提", exact: true }).click();
          await page.getByRole("textbox", { name: "输入", exact: true }).fill("这些开放的角落依赖什么共同条件？");
          held = new Promise(resolve => { release = resolve; }); const count = result.calls.length;
          await page.getByRole("button", { name: "追问", exact: true }).click();
          await page.waitForFunction(() => document.querySelector('[data-testid="dialogue-composer"]')?.getAttribute("aria-busy") === "true");
          while (result.calls.length === count) await frame(page);
          await note(`${action}-pending`);
          if (action === "scroll") {
            if (spec.touch) {
              const session = await context.newCDPSession(page);
              await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 580 }] });
              for (let step = 1; step <= 10; step++) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y: 580 - step * 30 }] });
              await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            } else {
              const r = await page.getByTestId("dialogue-panel").boundingBox();
              await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.wheel(0, 650);
            }
            await page.waitForFunction(() => document.querySelector('[data-testid="dialogue-panel"]').scrollTop > 100);
            await settleScroll(page);
          } else if (action === "keyboard") {
            await page.locator("#conversation-panel-heading").focus(); await page.keyboard.press("PageDown"); await settleScroll(page);
          } else if (action === "programmatic") {
            await page.getByTestId("dialogue-panel").evaluate(el => { el.scrollTop = 420; el.dispatchEvent(new Event("scroll")); });
          } else if (action === "edit") await page.getByRole("textbox", { name: "输入", exact: true }).fill("等待时先保留下一条问题");
          const before = await note(`${action}-before-response`, action === "scroll");
          const position = ["scroll", "keyboard"].includes(action) ? await anchor(page) : null;
          if (position) before.anchor = position;
          release();
          await page.waitForFunction(() => document.querySelector('[data-testid="dialogue-composer"]')?.getAttribute("aria-busy") === "false");
          const after = await note(`${action}-after-response`, action === "scroll");
          if (["scroll", "keyboard", "edit"].includes(action)) {
            assert.equal(after.heading, before.heading); assert(after.reading && after.arrival);
            assert.deepEqual(after.focus, before.focus, "Completion keeps the reader's focus");
            if (position) {
              const restored = await anchor(page, position.offset);
              after.anchor = restored;
              assert(restored && Math.abs(restored.top - position.top) <= 2, `Reading line is preserved: ${JSON.stringify({ action, position, restored })}`);
            }
            if (action === "edit") assert.equal(after.draft, "等待时先保留下一条问题");
            await page.getByRole("button", { name: "阅读新回应", exact: true }).click();
            await page.waitForFunction(() => document.querySelector("#conversation-panel-heading")?.textContent === "协商的余地");
            assert.equal(await page.getByRole("button", { name: "阅读新回应", exact: true }).count(), 0);
            if (action === "edit") {
              assert.equal(await page.getByRole("textbox", { name: "输入", exact: true }).inputValue(), "等待时先保留下一条问题");
              await page.getByRole("textbox", { name: "输入", exact: true }).fill("");
              await page.getByRole("button", { name: "写新想法", exact: true }).click();
            }
          } else assert.equal(after.heading, "协商的余地", "Idle and programmatic restoration retain automatic follow");
        }
        await open();
        for (const [width, height] of [[spec.width, spec.height], ...(spec.touch ? [[320, 568], [844, 390]] : [[768, 1024]])]) {
          await page.setViewportSize({ width, height }); await frame(page);
          for (const [label, top] of [["middle", 650], ["bottom", 100_000]]) {
            await page.getByTestId("dialogue-panel").evaluate((el, top) => { el.scrollTop = top; el.dispatchEvent(new Event("scroll")); }, top);
            const value = await note(`return-${width}-${height}-${label}`, true);
            assert(value.back?.visible && value.back.hittable && value.back.height >= 44, "Return stays visible and hittable while reading");
          }
        }
        await page.setViewportSize({ width: spec.width, height: spec.height }); await frame(page);
        await page.getByTestId("dialogue-panel").evaluate(el => { el.scrollTop = 650; el.dispatchEvent(new Event("scroll")); });
        await close(); await open(); assert.equal((await state(page)).scrollTop, 650);
        await page.reload({ waitUntil: "networkidle" });
        await page.waitForFunction(() => document.querySelector('#dialogue-reading-drawer[data-open="true"]'));
        assert.equal((await note("reading-refresh", true)).scrollTop, 650);
        const original = await state(page);
        await moreAction("新建工作区"); const existing = await note("workspace-b-created"); await close();
        await moreAction(original.workspaceTitle); await moreAction("重命名工作区");
        const rename = page.getByRole("textbox", { name: "工作区名称", exact: true });
        await rename.fill("A 尚未提交的标题");
        const inView = await rename.evaluate(input => {
          const form = input.form.getBoundingClientRect();
          const menu = document.querySelector('[data-testid="dialogue-more-button"]').getBoundingClientRect();
          return form.left >= 0 && form.right <= innerWidth && menu.right <= innerWidth && menu.bottom <= form.top;
        });
        assert(inView, "The title editor fits below the navigation without pushing More off screen");
        await moreAction(existing.workspaceTitle);
        assert.equal((await note("rename-existing-switch", true)).rename, undefined);
        await moreAction("重命名工作区");
        assert.equal(await page.getByRole("textbox", { name: "工作区名称", exact: true }).inputValue(), existing.workspaceTitle);
        await page.getByRole("textbox", { name: "工作区名称", exact: true }).fill("B 的独立名称");
        await page.getByRole("button", { name: "保存工作区名称", exact: true }).click();
        await moreAction(original.workspaceTitle); await moreAction("重命名工作区");
        assert.equal(await page.getByRole("textbox", { name: "工作区名称", exact: true }).inputValue(), original.workspaceTitle);
        await page.getByRole("textbox", { name: "工作区名称", exact: true }).fill("A 仍未提交的标题");
        await moreAction("新建工作区");
        const created = await note("rename-new-workspace", true); assert.equal(created.rename, undefined);
        assert.equal(created.workspaceTitle, "未命名工作区");
        assert.deepEqual(result.errors, []); result.passed = true;
      } catch (error) {
        result.failure = String(error); await page.screenshot({ path: path.join(outputDir, `reading-${spec.name}-failure.png`) }).catch(() => {}); throw error;
      } finally { release?.(); await context.close(); setActivePage(null); }
    }
    if (part === "all" || part === "ordinary") {
      results.push(...await runOrdinaryReading(browser, { baseUrl, outputDir, setActivePage }));
    }
    assert.equal(results.length, part === "all" ? 6 : part === "ordinary" ? 4 : 1);
    return { name: "reading-continuity", results };
  } finally { await writeFile(path.join(outputDir, "reading-continuity.json"), `${JSON.stringify({ baseUrl, results }, null, 2)}\n`); }
}

async function runOrdinaryReading(browser, { baseUrl, outputDir, setActivePage }) {
  const results = [];
  for (const spec of [{ name: "desktop", width: 1280, height: 720 }, { name: "tablet-768", width: 768, height: 900 },
    { name: "mobile-390", width: 390, height: 844 }, { name: "mobile-320", width: 320, height: 640 }]) {
    const context = await browser.newContext({ viewport: { width: spec.width, height: spec.height }, deviceScaleFactor: 1,
      hasTouch: spec.width < 500, isMobile: spec.width < 500 });
    const fixture = structuredClone(thoughtFlowFixture), graph = fixture.graph;
    const long = graph.nodes.root.text;
    fixture.focusedNodeId = fixture.composerParentId = "positive";
    graph.nodes.root = { ...graph.nodes.root, text: "把想法变成可以检验的一步", meta: { label: "起点" }, children: ["positive", "negative"] };
    for (const [id, branchType, label] of [["positive", "正", "写作来源"], ["negative", "反", "阅读参考"]]) graph.nodes[id] = {
      id, kind: "assistant", branchType, text: long, parents: ["root"], children: ["synthesis"], createdAt: "2026-10-29T00:00:01Z",
      meta: { label, fissionGroupId: "pair", summary: "让下一步可以被重新检验。", change: "让下一步可以被重新检验。" }
    };
    graph.nodes.synthesis = { id: "synthesis", kind: "assistant", branchType: "合", text: long, parents: ["positive", "negative"], children: [],
      createdAt: "2026-10-29T00:00:02Z", meta: { label: "共同检验", sourceNodeIds: ["positive", "negative"], summary: "让行动留下可判断的证据。" } };
    await context.addInitScript(data => {
      localStorage.setItem("anicca.dialogue.stageText.v1", "on");
      localStorage.setItem("anicca_workspace_v2", JSON.stringify(data)); localStorage.setItem("anicca:seed-guide:v1", "done");
    }, fixture);
    if (spec.width < 500) await context.addInitScript(({ width, height }) => {
      const events = new EventTarget();
      const viewport = { width, height, offsetTop: 0, offsetLeft: 0, scale: 1,
        addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) };
      Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
      window.__setReaderKeyboard = open => { viewport.height = open ? height - 230 : height; events.dispatchEvent(new Event("resize")); };
    }, spec);
    const page = await context.newPage(); setActivePage(page);
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    const result = { name: `ordinary-${spec.name}`, passed: false, errors }; results.push(result);
    try {
      await page.goto(`${baseUrl}/dialogue`, { waitUntil: "networkidle" });
      const input = page.getByRole("textbox", { name: "输入", exact: true });
      const draft = "我想先留下一个能在明天重读时判断对错的小问题。";
      await input.fill(draft);
      await page.getByTestId("dialogue-stage-node-negative").press("Enter");
      const panel = page.getByTestId("dialogue-panel"); await panel.waitFor();
      if (spec.width < 500) await input.tap(); else await input.click();
      assert(await panel.isVisible(), "Focusing ordinary writing preserves the reference");
      assert((await page.getByLabel("续写对象", { exact: true }).innerText()).includes("写作来源"), "Browsing preserves the unfinished draft's source");
      await frame(page);
      result.geometry = await page.evaluate(() => {
        const body = document.querySelector("[data-seed-passage]"), panel = document.querySelector('[data-testid="dialogue-panel"]');
        const b = body.getBoundingClientRect(), p = panel.getBoundingClientRect();
        return { width: innerWidth, height: innerHeight, visibleLines: (Math.min(p.bottom, b.bottom) - Math.max(p.top, b.top)) / parseFloat(getComputedStyle(body).lineHeight),
          fontSize: parseFloat(getComputedStyle(body).fontSize), overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      assert(result.geometry.visibleLines >= (spec.width === 320 ? 6 : 8), JSON.stringify(result.geometry));
      assert(result.geometry.fontSize >= 16); assert(!result.geometry.overflow);
      await page.screenshot({ path: path.join(outputDir, `read-write-${spec.name}.png`) });
      await input.press("Escape"); assert(await panel.isVisible());
      const back = page.getByRole("button", { name: "返回种子，收起阅读", exact: true });
      assert(await back.evaluate(button => button === document.activeElement));
      await back.press("Escape"); await panel.waitFor({ state: "hidden" }); await waitForSeedLayout(page);
      const centers = () => page.locator("[data-seed-concept]").evaluateAll(nodes => Object.fromEntries(nodes.map(node => {
        const r = node.getBoundingClientRect(); return [node.dataset.seedConcept, { x: r.x + r.width / 2, y: r.y + r.height / 2 }];
      })));
      const before = await centers();
      await page.getByTestId("dialogue-stage-node-negative").press("Enter"); await panel.waitFor(); await waitForSeedLayout(page);
      // Reading gathers the stage into one main drop with satellites, then gives every seed back its place.
      result.readingRoles = await page.locator("[data-reading-role]").evaluateAll(nodes => nodes.map(node => node.dataset.readingRole));
      assert(result.readingRoles.includes("main") && result.readingRoles.includes("satellite"), `Reading orbits the read seed: ${result.readingRoles}`);
      await back.press("Escape"); await panel.waitFor({ state: "hidden" }); await waitForSeedLayout(page);
      const after = await centers();
      result.maxStageShift = Math.max(...Object.keys(before).map(id => Math.hypot(before[id].x - after[id].x, before[id].y - after[id].y)));
      assert(result.maxStageShift < 4, `Closing reading restores the stage: ${result.maxStageShift}`);
      await page.getByTestId("dialogue-stage-node-negative").press("Enter"); await panel.waitFor(); await waitForSeedLayout(page);
      const row = page.getByRole("group", { name: "相关种子", exact: true });
      const compact = spec.width <= 768;
      assert.equal(await row.count(), compact ? 1 : 0, "Only the compact reader puts satellites above its text");
      const drop = compact ? row.getByRole("button", { name: "读「写作来源」", exact: true }).locator("span").first()
        : page.getByTestId("dialogue-stage-node-positive");
      const label = compact ? row.getByRole("button", { name: "读「阅读参考」", exact: true }).getByText("阅读参考", { exact: true })
        : page.getByTestId("dialogue-stage-node-negative").locator("[data-seed-caption]");
      const activate = target => spec.width < 500 ? target.tap() : target.click();
      await activate(drop);
      await panel.getByRole("heading", { name: "写作来源", exact: true }).waitFor();
      await waitForSeedLayout(page);
      await activate(label);
      await panel.getByRole("heading", { name: "阅读参考", exact: true }).waitFor();
      assert.equal(await input.inputValue(), draft, "Switching satellites preserves the unfinished draft");
      if (spec.width < 500) {
        await input.focus();
        await page.evaluate(() => window.__setReaderKeyboard(true));
        await row.waitFor({ state: "hidden" });
        await panel.getByRole("heading", { name: "阅读参考", exact: true }).waitFor();
        await page.evaluate(() => window.__setReaderKeyboard(false));
        await row.waitFor();
        assert.equal(await input.inputValue(), draft, "The reader and draft survive the keyboard resizing the viewport");
      }
      await page.getByRole("button", { name: "继续写", exact: true }).click();
      assert(await panel.isVisible()); assert((await page.getByLabel("续写对象", { exact: true }).innerText()).includes("阅读参考"));
      await page.getByRole("button", { name: "写新想法", exact: true }).click();
      assert(await panel.isVisible()); assert.equal(await page.getByLabel("续写对象", { exact: true }).count(), 0, "A fresh thought carries no caption");
      await page.getByRole("button", { name: "演化全景", exact: true }).click();
      const overview = page.getByTestId("evolution-overview");
      await page.waitForFunction(() => [...document.querySelectorAll("canvas")].some(canvas => canvas.dataset.visibleNodes === "4"));
      await overview.evaluate(element => Promise.all(element.getAnimations({ subtree: true })
        .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime))
        .map(animation => animation.finished.catch(() => {}))));
      const enter = await overview.getByRole("button", { name: "进入种子", exact: true }).boundingBox();
      assert(enter && enter.y >= 0 && enter.y + enter.height <= spec.height && enter.height >= 44);
      assert(await overview.getByRole("button", { name: "进入种子", exact: true }).evaluate(button => {
        const box = button.getBoundingClientRect(), clip = button.closest("aside").getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return box.top >= clip.top && box.bottom <= clip.bottom && (hit === button || button.contains(hit));
      }), "Enter is visible and hittable without scrolling the detail");
      await page.screenshot({ path: path.join(outputDir, `four-node-overview-${spec.name}.png`) });
      await overview.getByRole("button", { name: "返回种子", exact: true }).click();
      assert(await panel.isVisible()); assert.equal(await input.inputValue(), draft);
      assert.equal(await page.getByLabel("续写对象", { exact: true }).count(), 0, "A fresh thought carries no caption");
      assert.deepEqual(errors, []); result.passed = true;
    } catch (error) {
      result.failure = String(error); await page.screenshot({ path: path.join(outputDir, `read-write-${spec.name}-failure.png`) }).catch(() => {}); throw error;
    } finally { await context.close(); setActivePage(null); }
  }
  return results;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outputDir = process.env.ANICCA_QA_OUTPUT || `/tmp/anicca-reading-continuity-${Date.now()}`;
  const browser = await chromium.launch({ headless: true,
  ...(process.env.DIALOGUE_SMOKE_BROWSER_EXECUTABLE_PATH ? { executablePath: process.env.DIALOGUE_SMOKE_BROWSER_EXECUTABLE_PATH } : {}), args: process.platform === "darwin" ? ["--use-angle=metal"]
    : ["--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader"] });
  try {
    for (const [index, baseUrl] of (process.env.ANICCA_QA_URLS || "http://127.0.0.1:48842/Anicca").split(",").entries()) {
      const folder = path.join(outputDir, `${index}-${new URL(baseUrl).hostname}`);
      await runReadingContinuity(browser, { baseUrl, outputDir: folder, setActivePage() {} });
      console.log(JSON.stringify({ baseUrl, passed: true, evidence: folder }));
    }
  } finally { await browser.close(); }
}
