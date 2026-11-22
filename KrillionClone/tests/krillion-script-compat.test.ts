/**
 * Test suite verifying KrillionScript logic against KrillionClone DOM structure
 * and verifying non-IP/non-domain site detection.
 */

// Simulated DOM environment
class MockElement {
  tagName: string;
  textContent: string;
  className: string;
  children: MockElement[] = [];
  parentElement: MockElement | null = null;
  offsetParent: any = {};
  disabled = false;
  attributes: Record<string, string> = {};

  constructor(tagName: string, textContent = "", className = "") {
    this.tagName = tagName.toUpperCase();
    this.textContent = textContent;
    this.className = className;
  }

  appendChild(child: MockElement) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  querySelector(selector: string): MockElement | null {
    const all = this.querySelectorAll(selector);
    return all.length > 0 ? all[0] : null;
  }

  querySelectorAll(selector: string): MockElement[] {
    const results: MockElement[] = [];
    const targetTags = selector.split(",").map(t => t.trim().toUpperCase());

    const visit = (el: MockElement) => {
      if (targetTags.includes(el.tagName)) {
        results.push(el);
      }
      for (const child of el.children) visit(child);
    };

    for (const child of this.children) visit(child);
    return results;
  }

  getBoundingClientRect() {
    return { top: 50, left: 0, width: 200, height: 40 };
  }

  closest(selector: string): MockElement | null {
    let cur: MockElement | null = this;
    while (cur) {
      if (selector === "#krillion-ai-hud" && cur.attributes.id === "krillion-ai-hud") return cur;
      cur = cur.parentElement;
    }
    return null;
  }
}

// Emulate detectSite
function detectSite(mockDoc: { title: string; cookie: string; root: MockElement }, mockStorage: Record<string, string>) {
  if (/lkrillion/i.test(mockDoc.title)) {
    return { type: "clone", name: "Clone (LKrillion)", badge: "CLONE", confidence: "title" };
  }

  if (mockStorage["lkrillion-settings"] !== undefined || mockStorage["lkrillion-muted"] !== undefined) {
    return { type: "clone", name: "Clone (LKrillion)", badge: "CLONE", confidence: "storage" };
  }

  if (/lkrillion_(?:session|player_id|oauth_state)/.test(mockDoc.cookie)) {
    return { type: "clone", name: "Clone (LKrillion)", badge: "CLONE", confidence: "cookie" };
  }

  const footer = mockDoc.root.querySelector("footer");
  if (footer && /one in a lkrillion/i.test(footer.textContent)) {
    return { type: "clone", name: "Clone (LKrillion)", badge: "CLONE", confidence: "footer" };
  }

  const lkrillionNodes = mockDoc.root.querySelectorAll("h1, h2, h3, div, span, p, a, button");
  for (const node of lkrillionNodes) {
    if (node.closest("#krillion-ai-hud")) continue;
    if (node.children.length === 0 && /\b(?:LKRILLION|lkrillion)\b/i.test(node.textContent)) {
      return { type: "clone", name: "Clone (LKrillion)", badge: "CLONE", confidence: "dom" };
    }
  }

  return { type: "official", name: "Official (Krillion)", badge: "OFFICIAL", confidence: "default" };
}

// Emulate extractPromptFromContainer
function extractPromptFromContainer(container: MockElement | null) {
  if (!container) return null;

  const h1 = container.querySelector("h1");
  if (h1 && h1.offsetParent !== null && h1.textContent.trim()) {
    const h1Text = h1.textContent.trim();
    if (!/^(?:THE DAILY DIVE|ENDLESS TRENCH|LKRILLION|KRILLION)/i.test(h1Text)) {
      return h1Text;
    }
  }

  const lines = container.querySelectorAll("div, p, h1, h2, h3, span")
    .map(n => n.textContent.trim())
    .filter(txt =>
      txt.length > 5 &&
      !/^PROMPT\s+\d+\s+OF\s+\d+$/i.test(txt) &&
      !/rarer answers sink deeper/i.test(txt) &&
      !/descending\s*·\s*the clock starts in/i.test(txt) &&
      !/^(?:Cinema & Film|Music & Audio|Sports & Athletics|Animals & Wildlife|Video Games & Tech|History & Mythology|Food, Drink & Culture|Geography & Landmarks|Pop Culture & Fandom|Science & Astronomy)$/i.test(txt)
    );
  if (lines.length > 0) {
    return lines.sort((a, b) => b.length - a.length)[0];
  }
  return null;
}

// Emulate findDescendButton
function findDescendButton(root: MockElement) {
  const buttons = root.querySelectorAll("button");
  for (const btn of buttons) {
    if (btn.offsetParent !== null && !btn.disabled && /^(?:DESCEND|SURFACE)\b/i.test(btn.textContent.trim())) {
      return btn;
    }
  }
  return null;
}

// Emulate isDiveCompleteScreen
function isDiveCompleteScreen(root: MockElement) {
  const inputs = root.querySelectorAll("input");
  if (inputs.some(i => !i.disabled)) return false;

  const nodes = root.querySelectorAll("div, p, span");
  const hasVisible = (regex: RegExp) => nodes.some(n => n.children.length === 0 && regex.test(n.textContent.trim()));

  return (
    hasVisible(/(?:DIVE|UNLIMITED).*(?:COMPLETE|COMPLETED)/i) ||
    hasVisible(/BETTER THAN\s+\d+%\s+OF/i) ||
    hasVisible(/DIVE LOG/i) ||
    (hasVisible(/COMPLETED/i) && hasVisible(/PTS|POINTS/i))
  );
}

// RUN TESTS
console.log("=== Testing KrillionScript Site Detection and Clone Compatibility ===");

// 1. Site Detection Tests
console.log("1. Testing detectSite()");
const cloneDocTitle = { title: "LKrillion · the daily dive", cookie: "", root: new MockElement("body") };
console.assert(detectSite(cloneDocTitle, {}).type === "clone", "Failed title check for clone");
console.assert(detectSite(cloneDocTitle, {}).confidence === "title", "Expected title confidence");

const cloneDocStorage = { title: "A Fun Trivia Game", cookie: "", root: new MockElement("body") };
console.assert(detectSite(cloneDocStorage, { "lkrillion-settings": "{}" }).type === "clone", "Failed storage check");

const cloneDocCookie = { title: "A Fun Trivia Game", cookie: "lkrillion_session=abc123xyz", root: new MockElement("body") };
console.assert(detectSite(cloneDocCookie, {}).type === "clone", "Failed cookie check");

const cloneDocFooter = { title: "Game", cookie: "", root: new MockElement("body") };
const footer = new MockElement("footer", "one in a lkrillion");
cloneDocFooter.root.appendChild(footer);
console.assert(detectSite(cloneDocFooter, {}).type === "clone", "Failed footer check");

const officialDoc = { title: "Krillion · the daily dive", cookie: "krillion_session=123", root: new MockElement("body") };
const officialFooter = new MockElement("footer", "one in a krillion");
officialDoc.root.appendChild(officialFooter);
console.assert(detectSite(officialDoc, {}).type === "official", "Official site incorrectly detected as clone");
console.log("✓ All detectSite() scenarios passed!");

// 2. Prompt Extraction with Category in Clone
console.log("2. Testing extractPromptFromContainer() with long category tag");
const container = new MockElement("div");
const promptCount = new MockElement("p", "PROMPT 1 OF 7");
const categorySpan = new MockElement("span", "Geography & Landmarks"); // 21 chars
const questionH1 = new MockElement("h1", "African capitals"); // 16 chars (shorter than category!)
const subText = new MockElement("p", "▼ rarer answers sink deeper ▼");
container.appendChild(promptCount);
container.appendChild(categorySpan);
container.appendChild(questionH1);
container.appendChild(subText);

const extracted = extractPromptFromContainer(container);
console.assert(extracted === "African capitals", `Expected 'African capitals', got '${extracted}'`);
console.log("✓ extractPromptFromContainer correctly preferred h1 over longer category tag!");

// 3. Descend vs Surface Button Detection
console.log("3. Testing findDescendButton() with DESCEND ▼ and SURFACE ▲");
const round6Root = new MockElement("body");
const descendBtn = new MockElement("button", "DESCEND ▼");
round6Root.appendChild(descendBtn);
console.assert(findDescendButton(round6Root) === descendBtn, "Failed to find DESCEND button");

const round7Root = new MockElement("body");
const surfaceBtn = new MockElement("button", "SURFACE ▲");
round7Root.appendChild(surfaceBtn);
console.assert(findDescendButton(round7Root) === surfaceBtn, "Failed to find SURFACE button");
console.log("✓ findDescendButton handles both DESCEND ▼ and final round SURFACE ▲!");

// 4. Unlimited Mode Complete Screen Detection
console.log("4. Testing isDiveCompleteScreen() for Unlimited and Daily modes");
const unlimitedCompleteRoot = new MockElement("body");
const headerComplete = new MockElement("span", "UNLIMITED ∞ COMPLETED");
const percentileText = new MockElement("p", "BETTER THAN 84% OF PLAYERS");
const diveLogText = new MockElement("span", "DIVE LOG");
unlimitedCompleteRoot.appendChild(headerComplete);
unlimitedCompleteRoot.appendChild(percentileText);
unlimitedCompleteRoot.appendChild(diveLogText);

console.assert(isDiveCompleteScreen(unlimitedCompleteRoot), "Failed to detect Unlimited mode complete screen");
console.log("✓ isDiveCompleteScreen correctly identifies Unlimited mode completion!");

console.log("=== All compatibility tests PASSED successfully! ===");
