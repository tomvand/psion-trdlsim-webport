/* ============================================================================
 * TRDLsim webport - js/runtime/dlgview.js
 *
 * Written by AI via opencode (agent: opencode/mimo-v2.6-flash-free).
 *
 * EPOC32 dialog VIEW layer: canvas-rendered dialog chrome, item drawing,
 * focus, pen handling and the choice popup, translated from OpoLua's
 * dialog.lua (Series 5 path only - no Series 3, no dFILE/dEDITMULTI/
 * dLONG/dFLOAT/dDATE/dPOSITION, no menu scrollbar) and menu.lua:
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) -
 *   behaviour translated, not copied.
 * OPL-facing semantics (d* constructors, DIALOG, writebacks, result codes,
 * button matching) stay in dialogs.js; this file only renders and routes
 * input while dlgActive is set. Both port variants use the same renderer -
 * colours come from PAL (gfx.js), so Faithful turns the dialogs EPOC
 * white/grey automatically.
 *
 * Baked-in decisions (user 2026-11-28/12-01):
 * - dTIME: OpoLua's part editor (DialogItemPartEditor/DialogItemEditTime,
 *   dialog.lua:701-920, 997-1130), restricted to the 24-hour HH:MM subset
 *   this game's flags (8) ask for: hour + minute parts, click a part to
 *   select it, digits replace the selection and a full part hands over to
 *   the next one - typing "1430" overwrites the whole time. No seconds,
 *   12-hour or am/pm parts (user decision: HH:MM only, no call site).
 * - choice popup: no menu scrollbar (scrollbar.lua not ported) - content
 *   clips at the screen edge instead.
 * - tall dialogs clip like OpoLua (Edit timetable needs ~262px on a 240px
 *   screen; "most timetables should be short enough").
 * - validation messages go through gIPRINT(text, KBusyTopRight) + a.msg.
 *
 * License: MIT (c) tomvand
 * ========================================================================== */

// ----------------------------------------------------------------------------
// EPOC keycodes (OpoLua const.lua) - not declared anywhere else in js/, so
// the 16-bit and 32-bit forms live here. The browser mapping (events.js
// evKeycodeFromDOM) produces the 32-bit arrow/page forms; the editor also
// accepts the 16-bit forms because OpoLua's editor does.
// ----------------------------------------------------------------------------
const KKeyDel = 8;
const KKeyTab = 9;
const KKeyEnter = 13;
const KKeyEsc = 27;
const KKeySpace = 32;
const KKeyUpArrow = 256;
const KKeyDownArrow = 257;
const KKeyRightArrow = 258;
const KKeyLeftArrow = 259;
const KKeyPageUp = 260;
const KKeyPageDown = 261;
const KKeyPageLeft = 262;
const KKeyPageRight = 263;
const KKeyPageLeft32 = 4098;    // Home
const KKeyPageRight32 = 4099;   // End
const KKeyPageUp32 = 4100;
const KKeyPageDown32 = 4101;
const KKeyLeftArrow32 = 4103;
const KKeyRightArrow32 = 4104;
const KKeyUpArrow32 = 4105;
const KKeyDownArrow32 = 4106;
const KTabCharacter = 9;        // OpoLua const.lua KTabCharacter (0x09)

// OPL dialog flags (const.lua) - KDlgButRight lives in dialogs.js
const KDlgNoTitle = 2;
const KDlgFillScreen = 4;
const KDlgNoDrag = 8;
const KDlgDensePack = 16;

// Button flags/keys (const.lua)
const KDButtonNoLabel = 0x100;
const KDButtonPlainKey = 0x200;
const KDlgKeyNames = {          // Button:getLabel raw-key names (dialog.lua:2139)
  [KKeyDel]: "Del", [KKeyTab]: "Tab", [KKeyEnter]: "Enter",
  [KKeyEsc]: "Esc", [KKeySpace]: "Space",
};

// Series 5 layout metrics (dialog.lua:32-42, 2533-2544; menu.lua:375-385)
const KDlgFontArialNormal15 = 0x100001F5;
const KDlgFontArialBold11 = 0x100001F0;
const KDlgFontArialNormal11 = 0x100001F3;
const KDlgFontEiksym15 = 0x100000CD;
const KDlgBorder = 4;           // 1px black box + 3px gXBORDER
const KDlgTitleBarSpace = 4;
const KDlgBottomMargin = 4;
const KDlgLineTextYOffset = 4;
const KDlgLineGap = 1;
const KDlgHMargin = 8;          // 2 when dense
const KDlgPromptGap = 22;       // >= arrow size: the left arrow sits in it
const KDlgEditTextSpace = 2;
const KDlgChoiceTextSpace = 3;
const KDlgChoiceArrowSize = 14; // 12 + kChoiceArrowSpace
const KDlgChoiceArrowSpace = 2;
const KDlgButtonSpacing = 10;
const KDlgButtonMinW = 50;      // kSeries5ButtonMinWidth
const KDlgButtonMinH = 23;      // kButtonDefaultHeight
const KDlgButtonYOffset = 9;    // DialogButtonGroup.buttonYOffset (S5)
const KDlgLabelHeight = 12;     // DialogButtonGroup.labelHeight (S5)
const KDlgButtS5 = 2;           // KButtS5 -> gBUTTON type
// DialogWindow.new / MenuPane.new create flags (S5 4Gray + shadow +
// (shadowHeight/2 << 8) = 0x211); gCREATE stores flags & 0xF as
// displayMode = 1 (4Gray -> not colour, title bar lightGrey).
const KDlgCreateFlags = 0x211;
const KDlgChoiceLeftArrow = "3";   // EIKSYM15
const KDlgChoiceRightArrow = "1";
const KDlgTickMark = ".";          // EIKSYM15

// Popup (menu.lua S5 path) geometry
const KPopBorder = 4;
const KPopInsetTop = 5;
const KPopInsetLeft = 5;
const KPopInsetBottom = 5;
const KPopInsetRight = 5;
const KPopMarginTop = 3;
const KPopMarginLeft = 15;
const KPopMarginBottom = 1;
const KPopMarginRight = 20;
const KPopContentOffset = 2;    // first item's y offset when not scrolling
const KPopShadowHeight = 4;
const KPopCloseDelay = 250;     // PAUSE(5) after choose (menu.lua:259)

// ----------------------------------------------------------------------------
// Small helpers
// ----------------------------------------------------------------------------

// menu.lua wrapIndex / dialog.lua:44 (1-based). JS % keeps the sign of the
// dividend, so the extra ((i-1)%n + n)%n restores Lua's non-negative
// modulo: dvWrapIndex(0, 3) must be 3, not 0.
function dvWrapIndex(i, n) {
  return 1 + (((i - 1) % n) + n) % n;
}

function dvPointIn(x, y, rx, ry, rw, rh) {
  return x >= rx && x < rx + rw && y >= ry && y < ry + rh;
}

function dvPromptWidth(item) {
  // View:getPromptWidth (dialog.lua:53): nil prompt = no prompt area
  if (item.prompt == null) return null;
  return gTWIDTH(item.prompt, item.fontId).w;
}

function dvIsFocussable(item) {
  if (item.type === "text") return !!item.selectable;
  return item.type === "choice" || item.type === "checkbox" ||
         item.type === "edit" || item.type === "time";
}

function dvChoicesWidth(item) {
  if (item.type === "checkbox") return 18;      // DialogCheckbox:getChoicesWidth
  let max = 0;
  for (const c of item.choices) {
    max = Math.max(gTWIDTH(c, item.fontId).w, max);
  }
  return max + 2 * KDlgChoiceTextSpace;
}

// Item contentSize (dialog.lua per-type overrides); heightHint = lineHeight.
function dvContentSize(item) {
  switch (item.type) {
    case "text":
      return {
        w: gTWIDTH(item.value, item.fontId).w,
        h: item.heightHint + (item.lineBelow ? (item.densePack ? 2 : 1) : 0),
      };
    case "separator":
      return { w: 0, h: 1 };                     // DialogItemSeparator
    case "choice":
    case "checkbox":
      return { w: dvChoicesWidth(item) + KDlgChoiceArrowSize, h: item.heightHint };
    case "edit":
      // "@" = widest char in the dialog font (dialog.lua:416)
      return {
        w: gTWIDTH("@".repeat(item.len), item.fontId).w + 2 * KDlgEditTextSpace,
        h: item.heightHint,
      };
    case "time": {
      // DialogItemPartEditor:contentSize (dialog.lua:826-839): the sum of
      // the part slots (prefix + maxChars digits) + 2*kEditTextSpace.
      let w = 2 * KDlgEditTextSpace;
      for (const p of item.parts) {
        if (p.prefix) w += gTWIDTH(p.prefix, item.fontId).w;
        w += gTWIDTH("0".repeat(p.maxChars), item.fontId).w;
      }
      return { w, h: item.heightHint };
    }
  }
  return { w: 0, h: item.heightHint };
}

// ----------------------------------------------------------------------------
// Buttons (Button / DialogButtonGroup, dialog.lua:2069-2331)
// ----------------------------------------------------------------------------

function dvButtonLabel(b) {
  // Button:getLabel (dialog.lua:2147) - nil when KDButtonNoLabel (S5 only)
  const key = b.key < 0 ? -b.key : b.key;
  if ((key & KDButtonNoLabel) !== 0) return null;
  const rawKey = key & 0xFF;
  const name = KDlgKeyNames[rawKey] || String.fromCharCode(rawKey).toUpperCase();
  if (/^[A-Z]$/.test(name) && (key & KDButtonPlainKey) === 0) {
    return "Ctrl+" + name;
  }
  return name;
}

function dvButtonContentSize(b) {
  // Button:contentSize, S5 branch (dialog.lua:2071-2099)
  const lines = String(b.text).split("\n");
  let textw = 0, texth = 0;
  for (const line of lines) {
    const m = gTWIDTH(line, b.buttonFontId);
    textw = Math.max(textw, m.w);
    texth += m.charh;
    if (b.oneline) break;
  }
  return {
    w: Math.max(textw + 8, KDlgButtonMinW),
    h: Math.max(texth + 12, KDlgButtonMinH),
  };
}

function dvButtonsContentSize(buttons, side) {
  // DialogButtonGroup:contentSize (dialog.lua:2234-2270)
  let maxW = 0, buttonsH = 0, hasLabels = false, sideh = 0;
  for (const b of buttons) {
    const cs = dvButtonContentSize(b);
    buttonsH = Math.max(buttonsH, cs.h);
    maxW = Math.max(maxW, cs.w);
    if (b.label) hasLabels = true;
    if (side) sideh += KDlgButtonYOffset + cs.h + (b.label ? KDlgLabelHeight : 0);
  }
  if (side) return { w: maxW + KDlgButtonSpacing, h: sideh, maxW, buttonsH };
  const h = KDlgButtonYOffset + buttonsH + (hasLabels ? KDlgLabelHeight : 0);
  const w = maxW * buttons.length + KDlgButtonSpacing * (buttons.length - 1);
  return { w, h, maxW, buttonsH };
}

function dvInitButtons(buttons, side, buttonFontId, labelFontId) {
  for (const b of buttons) {
    b.fontId = KDlgFontArialNormal15;
    b.buttonFontId = buttonFontId;
    b.labelFontId = labelFontId;
    b.type = KDlgButtS5;
    b.oneline = !side;
    b.pressed = false;
    b.label = dvButtonLabel(b);
  }
}

// ----------------------------------------------------------------------------
// dvLayout: full DIALOG sizing + item/button placement (dialog.lua:2491-2696)
// Mutates def.items (x/y/w/h, promptWidth, fontId, focus flags, per-type
// init) and def.buttons (x/y/w/h); returns the chrome geometry.
// Throws OplError(KErrInvalidArgs) for an empty dCHOICE list, like
// DialogChoiceList:init (dialog.lua:1592-1594) - before any window exists.
// ----------------------------------------------------------------------------
function dvLayout(def) {
  const dense = (def.flags & KDlgDensePack) !== 0;
  const fontId = KDlgFontArialNormal15;          // dialogFont (S5 default)
  const buttonFontId = KDlgFontArialBold11;
  const labelFontId = KDlgFontArialNormal11;
  const hMargin = dense ? 2 : KDlgHMargin;
  const lineHeight = dense ? 18 : 22;            // kDialogTight/LineHeight
  const border = KDlgBorder;
  const charh = gTWIDTH("", fontId).charh;      // View.charh (dialog.lua:2554)

  let maxWidth = 0, maxPromptWidth = 0, maxContentWidth = 0;
  let h = border;
  const hasTitle = (def.flags & KDlgNoTitle) === 0;
  if (hasTitle) {
    maxWidth = Math.max(gTWIDTH(def.title, fontId).w, maxWidth);
    h = h + lineHeight + KDlgTitleBarSpace;      // titleBarLineHeight = lineHeight
  }
  const titleBarHeight = h;

  // pass 1: per-type init + content sizes (dialog.lua:2571-2587)
  for (const item of def.items) {
    dvInitItem(item, lineHeight, fontId, charh, dense);
    const cs = dvContentSize(item);
    const pw = dvPromptWidth(item);
    if (pw !== null) {
      maxPromptWidth = Math.max(pw, maxPromptWidth);
      maxContentWidth = Math.max(cs.w, maxContentWidth);
    } else {
      maxWidth = Math.max(cs.w, maxWidth);       // prompt-less spans the width
    }
    h = h + cs.h + KDlgLineGap;
  }
  h = h + KDlgBottomMargin + border;

  // pass 2: buttons (dialog.lua:2591-2612)
  const numButtons = def.buttons ? def.buttons.length : 0;
  const side = numButtons > 0 && (def.flags & KDlgButRight) !== 0;
  let butw = 0, buth = 0, bs = null;
  if (numButtons > 0) {
    dvInitButtons(def.buttons, side, buttonFontId, labelFontId);
    bs = dvButtonsContentSize(def.buttons, side);
    butw = bs.w; buth = bs.h;
    if (side) {
      h = Math.max(h, titleBarHeight + buth + KDlgBottomMargin + border);
    } else {
      maxWidth = Math.max(bs.w, maxWidth);
      h = h + buth + KDlgLineGap;
    }
  }

  if (maxPromptWidth > 0) maxPromptWidth += KDlgPromptGap;
  maxWidth = Math.max(maxPromptWidth + maxContentWidth, maxWidth);

  let w = maxWidth + border + border + hMargin * 2;
  let rightHand = 0;
  if (numButtons > 0 && side) {
    rightHand = butw + hMargin;
    w = w + rightHand;
  }
  w = Math.min(w, SCREEN_W);
  h = Math.min(h, SCREEN_H);
  if (def.flags & KDlgFillScreen) { w = SCREEN_W; h = SCREEN_H; }

  // dPOSITION never occurs in the game: xpos/ypos are always 0 -> centred
  // (dialog.lua:2633-2647); negative/positive forms kept for completeness.
  const dvAxisPos = (pos, screen, size) => {
    if (pos < 0) return 0;
    if (pos === 0) return Math.floor((screen - size) / 2);
    return screen - size;
  };
  const winX = dvAxisPos(def.xpos, SCREEN_W, w);
  const winY = dvAxisPos(def.ypos, SCREEN_H, h);

  const L = {
    w, h, winX, winY, hasTitle, titleBarHeight, charh, lineHeight,
    hMargin, fontId, buttonFontId, labelFontId, side, butw, buth, border,
    itemWidth: w - border - border - hMargin * 2 - rightHand,
    rightHand, dense, firstFocus: -1, title: null,
  };

  // pass 3: place title + items (dialog.lua:2669-2686)
  let y = border;
  if (hasTitle) {
    L.title = { x: border, y, w: w - border - border, h: lineHeight };
    y = y + lineHeight + KDlgTitleBarSpace;
  }
  for (let i = 0; i < def.items.length; i++) {
    const item = def.items[i];
    item.promptWidth = maxPromptWidth;
    item.focusOrderIndex = i + 1;                // 1-based, like OpoLua
    item.x = border + hMargin;
    item.y = y;
    item.w = L.itemWidth;
    item.h = dvContentSize(item).h;
    if (L.firstFocus < 0 && dvIsFocussable(item)) L.firstFocus = i;
    y = y + item.h + KDlgLineGap;
  }

  // pass 4: place buttons (dialog.lua:2688-2696 + addButtonsToView:2272)
  if (numButtons > 0) {
    let gx, gy, gw;
    if (side) {
      gx = w - border - butw;
      gy = h - KDlgBottomMargin - border - buth; // uses the clamped h
      gw = butw;
    } else {
      gx = border + hMargin;
      gy = y;
      gw = L.itemWidth;
    }
    L.buttonGroup = { x: gx, y: gy, w: gw, h: buth };
    if (side) {
      let bx = gx, by = gy;
      for (const b of def.buttons) {
        const cs = dvButtonContentSize(b);
        b.x = bx; b.y = by; b.w = bs.maxW; b.h = cs.h;
        by = by + cs.h + KDlgButtonYOffset + (b.label ? KDlgLabelHeight : 0);
      }
    } else {
      const cw = bs.w;
      let bx = gx + Math.floor((gw - cw) / 2);
      for (const b of def.buttons) {
        b.x = bx; b.y = gy + KDlgButtonYOffset;
        b.w = bs.maxW; b.h = bs.buttonsH;
        bx = bx + bs.maxW + KDlgButtonSpacing;
      }
    }
  }

  return L;
}

// dvInitItem: per-item init (dialog.lua item:init overrides, S5 subset).
function dvInitItem(item, lineHeight, fontId, charh, dense) {
  item.fontId = fontId;
  item.heightHint = lineHeight;
  item.textYOffset = KDlgLineTextYOffset;
  item.densePack = dense;
  item.charh = charh;
  item.focus = false;
  item.promptWidth = 0;
  if (item.type === "edit") {
    // DialogItemEdit:init: whole text selected (dialog.lua:407-408)
    item.cursorPos = item.value.length + 1;
    item.anchor = 1;
  } else if (item.type === "time") {
    // DialogItemEditTime:init (dialog.lua:1001-1054) for the flags this
    // game passes (8 = KDTime24Hour): hour + minute parts; then
    // DialogItemPartEditor:init ends in setPart(1), i.e. the whole hour
    // part selected (setCursorPos(#value + 1, 1), dialog.lua:750-761).
    // No dvRedraw here: dvLayout runs before a.L exists.
    item.parts = [
      { type: "hour", value: "", maxChars: 2, min: 0, max: 23 },
      { type: "min", value: "", prefix: ":", maxChars: 2, min: 0, max: 59 },
    ];
    item.currentPart = 1;
    dlgTimeSetSeconds(item, item.value);
    item.cursorPos = item.parts[0].value.length + 1;
    item.anchor = 1;
  } else if (item.type === "checkbox") {
    item.choices = ["", KDlgTickMark];           // DialogCheckbox:init
    item.choiceFontId = KDlgFontEiksym15;
    item.choiceTextSpace = 1;
    item.index = item.value === KFalse ? 1 : 2;  // value == KFalse and 1 or 2
  } else if (item.type === "choice") {
    item.choiceTextSpace = KDlgChoiceTextSpace;
    if (item.choices.length === 0) {
      // OpoLua prints "Empty choices list in dCHOICE!" then errors
      throw new OplError(KErrInvalidArgs);
    }
    // OpoLua clamps in dCHOICE; keep the invariant if a test mutates it
    item.index = Math.min(Math.max(item.index, 1), item.choices.length);
  }
}

// ----------------------------------------------------------------------------
// Drawing (dialog.lua draw methods, Series 5 path). Ambient colour/font
// discipline follows OpoLua: dvDrawChrome establishes black ink, every item
// draw leaves black + the dialog font current (choice/buttons restore their
// font changes), so draws can rely on the ambient state like the originals.
// ----------------------------------------------------------------------------

// DIALOG chrome (dialog.lua:2645-2653): erase to the window background, 1px
// black box, 3px gXBORDER pattern inset at (1,1). OpoLua draws this once at
// creation; we repaint it on every full-window redraw (idempotent, and it
// guarantees a clean base). Background colour was set in dvOpen.
function dvDrawChrome(L) {
  gAT(0, 0);
  gFILL(L.w, L.h, 1);               // KgModeClear -> window bg (PAL.white)
  black();
  gBOX(L.w, L.h);
  gAT(1, 1);
  gXBORDER(2, 0x94, L.w - 2, L.h - 2);
}

// DialogTitleBar:draw (dialog.lua:279-321), Series 5 non-colour branch:
// lightGrey fill, black text at (x + hMargin, y + 2). The underline is
// Series 3 only; pressed = white fill while the bar is held for dragging.
function dvDrawTitle(def, L, pressed) {
  if (!L.title) return;
  gAT(L.title.x, L.title.y);
  if (pressed) white(); else lightGrey();
  gFILL(L.title.w, L.title.h);
  black();
  gFONT(L.fontId);
  drawText(def.title, L.title.x + L.hMargin, L.title.y + 2);
  black();
}

// View:drawPrompt (dialog.lua:191-214). nil prompt = no prompt area (the
// content starts at item.x); "" = zero-width prompt that still indents the
// content by the shared promptWidth. Focus inverts the prompt box.
function dvDrawPrompt(item) {
  const x = item.x;
  if (item.prompt == null) return x;
  const texty = item.y + item.textYOffset;
  black();
  gAT(x, texty - 1);
  const fillw = gTWIDTH(item.prompt, item.fontId).w, fillh = item.charh + 2;
  gFILL(fillw, fillh, 1);            // KgModeClear
  drawText(item.prompt, x, texty);
  if (item.focus) gFILL(fillw, fillh, 2);   // KgModeInvert
  return x + item.promptWidth;
}

// DialogItemText:draw (dialog.lua:360-379). Alignment is only honoured for
// prompt-less dTEXT (prompted ones always start after the prompt area).
function dvDrawTextItem(item) {
  let x = dvDrawPrompt(item);
  const texty = item.y + item.textYOffset;
  if (item.prompt == null) {
    const w = gTWIDTH(item.value, item.fontId).w;
    if (item.align === 2) x = x + Math.floor((item.w - w) / 2);
    else if (item.align === 1) x = x + item.w - w;
  }
  drawText(item.value, x, texty);
  if (item.lineBelow) {
    gAT(item.x, item.y + item.h - 1);
    gLINEBY(item.w, 0);
  }
}

// DialogItemSeparator:draw (dialog.lua:2063). OpoLua draws the line with
// the ambient ink left by the previous item (always black there); we set it
// explicitly because a redraw's ambient state is our own to define.
function dvDrawSeparator(item) {
  black();
  gAT(item.x, item.y);
  gLINEBY(item.w, 0);
}

// DialogChoiceList:draw (dialog.lua:1619-1666), Series 5 branch.
// typeable is false for dCHOICE here (only OpoLua's file chooser sets it),
// so the caret block never runs. Unfocused arrows are drawn with
// KgModeClear - i.e. in the background colour, invisible over the white
// dialog - exactly like OpoLua.
function dvDrawChoice(item) {
  const x = dvDrawPrompt(item);
  const texty = item.y + item.textYOffset;
  item.leftArrowX = x - KDlgChoiceArrowSize;   // sits in the prompt gap
  const choicesWidth = dvChoicesWidth(item);
  lightGrey();
  gAT(x, texty - 2);
  gBOX(choicesWidth, item.charh + 3);
  gAT(x + 1, texty - 1);
  white();
  gFILL(choicesWidth - 2, item.charh + 1);
  if (item.choiceFontId) gFONT(item.choiceFontId);  // checkbox: EIKSYM15
  black();
  drawText(item.choices[item.index - 1], x + item.choiceTextSpace, texty);
  item.rightArrowX = x + choicesWidth + KDlgChoiceArrowSpace;
  gFONT(KDlgFontEiksym15);
  const arrowMode = item.focus ? 0 : 1;             // KgModeSet / KgModeClear
  drawText(KDlgChoiceLeftArrow, item.leftArrowX, texty, arrowMode);
  drawText(KDlgChoiceRightArrow, item.rightArrowX, texty, arrowMode);
  gFONT(item.fontId);
}

// dTIME edits the current part's value - DialogItemPartEditor's editor
// holds just that part (dialog.lua:758); item.text is the composed
// "HH:MM" kept in sync for validation and tests. dEDIT has no separate
// buffer: item.value IS the text (header decision).
function dvGetBuf(item) {
  return item.type === "time" ? item.parts[item.currentPart - 1].value
                              : item.value;
}
function dvSetBuf(item, s) {
  if (item.type === "time") {
    item.parts[item.currentPart - 1].value = s;
    dlgTimeCompose(item);
  } else {
    item.value = s;
  }
}

// DialogItemEdit:drawPromptAndBox (dialog.lua:419-438), Series 5 branch.
// Returns [x, texty]: x is the prompt end (box left edge), text itself is
// drawn at x + kEditTextSpace.
function dvDrawPromptAndBox(item) {
  const x = dvDrawPrompt(item);
  const texty = item.y + item.textYOffset;
  const boxWidth = Math.min(dvContentSize(item).w, item.w - (x - item.x));
  lightGrey();
  gAT(x, texty - 2);
  gBOX(boxWidth, item.charh + 3);
  white();
  gAT(x + 1, texty - 1);
  gFILL(boxWidth - 2, item.charh + 1);
  black();
  gAT(x + 1, texty);
  return [x, texty];
}

// DialogItemEdit:updateCursorIfFocussed (dialog.lua:478-484) plus the
// DialogItemPartEditor:draw variant that hides the caret while a selection
// is shown (dialog.lua:866-876). The rect is window-relative like OpoLua's;
// flushGraphics renders it over the window.
function dvUpdateCursor(item) {
  if (!item.focus) return;
  if (item.type === "time") {
    // DialogItemPartEditor: no caret while the part is selected (the
    // selection marks the entry as ready, dialog.lua:866-876); otherwise
    // the caret sits inside the part after its prefix (getCursorPos,
    // dialog.lua:878-887; startx was recorded by the last draw).
    if (item.anchor !== item.cursorPos) {
      CURSOR(null);
      return;
    }
    const part = item.parts[item.currentPart - 1];
    const textw = gTWIDTH(part.value.slice(0, item.cursorPos - 1),
                          item.fontId).w;
    let x = part.startx + textw;
    if (part.prefix) x += gTWIDTH(part.prefix, item.fontId).w;
    CURSOR(dlgActive.win, x, item.y + item.textYOffset - 1,
           2, item.charh + 1);
    return;
  }
  const buf = dvGetBuf(item);
  const textw = gTWIDTH(buf.slice(0, item.cursorPos - 1), item.fontId).w;
  CURSOR(dlgActive.win,
         item.x + item.promptWidth + KDlgEditTextSpace + textw,
         item.y + item.textYOffset - 1,
         2, item.charh + 1);         // cursorWidth = 2, flashing (t = 0)
}

// DialogItemEdit:drawValue (dialog.lua:440-457): one buffer in the sunken
// box, invert the selection while focused, then place the caret.
function dvDrawEditor(item) {
  if (item.focus) CURSOR(null);      // don't let the caret composite mid-draw
  const xy = dvDrawPromptAndBox(item);
  const x = xy[0], texty = xy[1];
  const buf = dvGetBuf(item);
  drawText(buf, x + KDlgEditTextSpace, texty);
  if (item.focus && item.anchor !== item.cursorPos) {
    const lo = Math.min(item.anchor, item.cursorPos);
    const hi = Math.max(item.anchor, item.cursorPos);
    const selOffset = gTWIDTH(buf.slice(0, lo - 1), item.fontId).w;
    const selWidth = gTWIDTH(buf.slice(lo - 1, hi - 1), item.fontId).w;
    gAT(x + KDlgEditTextSpace + selOffset, texty - 1);
    gFILL(selWidth, item.charh + 1, 2);   // KgModeInvert
  }
  dvUpdateCursor(item);
}

// DialogItemPartEditor:draw (dialog.lua:841-865): each part lays its
// prefix + value into a fixed slot (maxChars digits), the current part's
// selection is inverted while focused, then the caret goes inside it.
// The part startx/width recorded here drive the pen hit-test.
function dvDrawTime(item) {
  if (item.focus) CURSOR(null);
  const xy = dvDrawPromptAndBox(item);
  let x = xy[0] + KDlgEditTextSpace;
  const texty = xy[1];
  for (let i = 0; i < item.parts.length; i++) {
    const part = item.parts[i];
    part.startx = x;
    if (part.prefix) {
      drawText(part.prefix, x, texty);
      x += gTWIDTH(part.prefix, item.fontId).w;
    }
    drawText(part.value, x, texty);
    if (item.focus && item.currentPart === i + 1 &&
        item.anchor !== item.cursorPos) {
      const lo = Math.min(item.anchor, item.cursorPos);
      const hi = Math.max(item.anchor, item.cursorPos);
      const selOffset = gTWIDTH(part.value.slice(0, lo - 1), item.fontId).w;
      const selWidth = gTWIDTH(part.value.slice(lo - 1, hi - 1), item.fontId).w;
      gAT(x + selOffset, texty - 1);
      gFILL(selWidth, item.charh + 1, 2);   // KgModeInvert
    }
    x += gTWIDTH("0".repeat(part.maxChars), item.fontId).w;
    part.width = x - part.startx;
  }
  dvUpdateCursor(item);
}

// Item dispatch (dialog.lua itemTypes map, the subset this game creates)
function dvDrawItem(item) {
  switch (item.type) {
    case "separator": dvDrawSeparator(item); break;
    case "text": dvDrawTextItem(item); break;
    case "choice":
    case "checkbox": dvDrawChoice(item); break;
    case "edit": dvDrawEditor(item); break;
    case "time": dvDrawTime(item); break;
  }
}

// DialogButtonGroup:draw (dialog.lua:2308-2331) + Button:draw
// (dialog.lua:2105-2119): the buttons first (gBUTTON from the button's
// position), then the ARIAL11 shortcut labels centred below each button at
// y + h + 2. Keyboard activation never sets b.pressed (OpoLua's
// Button:press does not either) - only pen drags do.
function dvDrawButtons(def, L) {
  for (const b of def.buttons) {
    gFONT(L.buttonFontId);
    gAT(b.x, b.y);
    gBUTTON(b.text, b.type, b.w, b.h, b.pressed ? 1 : 0);
    gFONT(L.fontId);
  }
  gFONT(L.labelFontId);
  for (const b of def.buttons) {
    if (b.label == null) continue;
    const textw = gTWIDTH(b.label, L.labelFontId).w;
    gAT(b.x + Math.floor((b.w - textw) / 2), b.y + b.h + 2);
    drawText(b.label);
  }
  gFONT(L.fontId);
}

// Full-window repaint: OpoLua draws the chrome once and then only the
// subviews with needsRedraw; we repaint everything because our redraws are
// whole-window and the chrome pass is idempotent.
function dvRedraw() {
  const a = dlgActive;
  if (!a) return;
  const def = a.def, L = a.L;
  gUSE(a.win);
  gFONT(L.fontId);
  dvDrawChrome(L);
  dvDrawTitle(def, L, !!a.titlePressed);
  for (const item of def.items) dvDrawItem(item);
  if (def.buttons) dvDrawButtons(def, L);
}

// dvOpen: snapshot the caller's graphics state, lay out (may throw
// OplError before any window exists - e.g. an empty dCHOICE list), create
// the window invisible, draw once, show it, start the frame pump. Called
// synchronously from dlgRun's promise executor: a throw here rejects that
// promise (dlgRun clears dlgActive first).
function dvOpen(a) {
  const def = a.def;
  a.saved = cur !== null ? saveGraphicsState() : null;  // DIALOG:2500
  a.L = dvLayout(def);
  a.win = gCREATE(a.L.winX, a.L.winY, a.L.w, a.L.h, false, KDlgCreateFlags);
  gFONT(a.L.fontId);
  gCOLORBACKGROUND(...PAL.white);    // OpoLua: 0xFF non-colour, retint PAL
  a.focus = a.L.firstFocus;          // first focussable item (moveFocusTo)
  a.titlePressed = false;
  a.dragging = null;
  a.capture = null;
  a.popup = null;
  if (a.focus >= 0) def.items[a.focus].focus = true;
  CURSOR(null);                      // the focused item re-places its caret
  dvRedraw();
  gVISIBLE(true);
  dlgStartPump();
}

// dvClose: destroy the window, restore the caller's graphics state (only
// if it is still live - the window may already have been closed), and
// recomposite: EPOC's window server repaints on close, our flush is
// explicit so the dialog disappears without waiting for the next frame.
function dvClose(a) {
  if (a.win != null && contexts.has(a.win)) gCLOSE(a.win);
  if (a.saved && contexts.has(a.saved.id)) restoreGraphicsState(a.saved);
  flushGraphics();
}

// ----------------------------------------------------------------------------
// Focus (DialogWindow:moveFocusTo / focus wrap, dialog.lua:2394-2411,
// 2457-2469). moveFocusTo asks canLoseFocus first and keeps the focus
// where it is when the check fails - only dTIME can refuse (its range
// check runs on focus loss as well as at dismiss, dialog.lua:1093).
// ----------------------------------------------------------------------------

function dvMoveFocus(a, newFocus) {
  const items = a.def.items;
  const old = a.focus;
  if (old >= 0 && old < items.length) {
    const oldItem = items[old];
    if (!dlgItemCanLoseFocus(oldItem, a)) return;   // focus stays put
    oldItem.focus = false;
    // DialogItemEdit:setFocus(false) / DialogChoiceList:setFocus(false)
    // clear the caret (dialog.lua:521-524, 1786-1790); only our editors
    // ever place one.
    if (oldItem.type === "edit" || oldItem.type === "time") CURSOR(null);
    // DialogItemPartEditor:setFocus(false) resets to part 1 (dialog.lua:742)
    if (oldItem.type === "time") dvTimeSetPart(oldItem, 1);
  }
  a.focus = newFocus;
  if (newFocus >= 0) items[newFocus].focus = true;
  dvRedraw();
}

// Up/Down focus wrap (dialog.lua:2394-2411): step through every item until
// the next focussable one; when no other exists the loop comes back to the
// current index and nothing moves (OpoLua's `newIdx ~= focussedItemIndex`).
function dvMoveFocusWrap(a, dir) {
  const items = a.def.items;
  const n = items.length;
  let idx = a.focus;
  for (let step = 0; step < n; step++) {
    idx = ((idx + dir) % n + n) % n;
    if (dvIsFocussable(items[idx])) break;
  }
  if (idx !== a.focus && dvIsFocussable(items[idx])) dvMoveFocus(a, idx);
}

// ----------------------------------------------------------------------------
// Item key handling (View:handleKeyPress overrides; editor.lua)
// ----------------------------------------------------------------------------

// DialogChoiceList:handleKeyPress (dialog.lua:1721-1781), non-typeable path
// (typeable is only ever set by OpoLua's file chooser, which we do not
// port). Printable keys are consumed even when no choice matches.
function dvChoiceKey(item, k, mods) {
  if (mods !== 0) return false;
  const n = item.choices.length;
  if (k === KKeyLeftArrow32) {
    item.index = dvWrapIndex(item.index - 1, n);
    dvRedraw();
    return true;
  }
  if (k === KKeyRightArrow32) {
    item.index = dvWrapIndex(item.index + 1, n);
    dvRedraw();
    return true;
  }
  if (k === KKeyTab) {
    dvPopupOpen(item);                 // displayPopupMenu (chunk 4)
    return true;
  }
  if (k >= 0x20 && k <= 0x7E) {
    // Find the next choice after the current one that starts with ch.
    // ch is NOT lowercased (dialog.lua:1758): like OpoLua's
    // oplUnicodeToKeycode our keycodes arrive lowercase for unshifted
    // letters, so the lowercased choice first letter matches.
    const ch = String.fromCharCode(k);
    let i = item.index + 1;
    for (let step = 0; step < n; step++) {
      if (i > n) i = 1;
      if (i === item.index) break;              // all the way round: bail
      if (item.choices[i - 1].slice(0, 1).toLowerCase() === ch) {
        item.index = i;
        dvRedraw();
        break;
      }
      i = i + 1;
    }
    return true;
  }
  return false;
}

// Editor:setValue (editor.lua:32-46). dvGetBuf/dvSetBuf address dTIME's
// current part and dEDIT's item.value; movableCursor is always true for
// the item types we create. onEditorChanged -> setNeedsRedraw
// (dialog.lua:823): the repaint is what makes typed characters appear.
function dvEditorSetValue(item, newVal, newCursorPos) {
  const buf = dvGetBuf(item);
  if (newVal === buf) return false;
  if (!dvCanUpdate(item, newVal)) return false;
  dvSetBuf(item, newVal);
  item.cursorPos = newCursorPos != null ? newCursorPos : newVal.length + 1;
  item.anchor = item.cursorPos;
  dvRedraw();
  return true;
}

// DialogItemEdit:canUpdate (dialog.lua:528-535): an over-len replacement
// rejects with an info print. DialogItemPartEditor:canUpdate
// (dialog.lua:789-805): "" always OK, a part with min/max rejects
// non-numeric input (the numeric check is what filters the time parts -
// digits only, no ':' mid-part) and maxChars caps the length, silently.
function dvCanUpdate(item, newVal) {
  if (item.type === "time") {
    // Quarantine: OpoLua's tonumber lets e.g. "1." through and then errors
    // in string.format("%02d") at validate - digits only here (which is
    // also what the EPOC field accepts). The ampm/negative branches have
    // no call site in this game's flags.
    if (newVal === "") return true;
    const part = item.parts[item.currentPart - 1];
    if ((part.min != null || part.max != null) && !/^\d+$/.test(newVal)) {
      return false;
    }
    if (part.maxChars != null && newVal.length > part.maxChars) return false;
    return true;
  }
  if (item.len != null && newVal.length > item.len) {
    gIPRINT("Maximum number of characters reached", KBusyTopRight);
    return false;
  }
  return true;
}

// Editor:setCursorPos (editor.lua:56-71); returns whether anything moved.
function dvSetCursor(item, pos, anchor) {
  const len = dvGetBuf(item).length;
  pos = Math.max(1, Math.min(len + 1, pos));
  if (anchor == null) anchor = pos;
  anchor = Math.max(1, Math.min(len + 1, anchor));
  if (pos !== item.cursorPos || anchor !== item.anchor) {
    item.cursorPos = pos;
    item.anchor = anchor;
    return true;
  }
  return false;
}

// Editor:insert (editor.lua:134-136): the new char replaces the selection.
function dvEditorInsert(item, ch) {
  const buf = dvGetBuf(item);
  const selStart = Math.min(item.anchor, item.cursorPos);
  const selEnd = Math.max(item.anchor, item.cursorPos);
  return dvEditorSetValue(item,
      buf.slice(0, selStart - 1) + ch + buf.slice(selEnd - 1),
      selStart + ch.length);
}

// Editor:handleKeyPress (editor.lua:77-132). Returns true when the key
// was consumed even if the buffer did not change - OpoLua's editor
// reports handled=true for rejected inserts. dTIME arrives here through
// dvTimeKey, which has already taken the arrows/Home/End.
function dvEditorKey(item, k, mods) {
  const shift = (mods & KModOpl.shift) !== 0;
  const anchor = shift ? item.anchor : undefined;   // nil = no shift held
  const hasSel = item.anchor !== item.cursorPos;
  const buf = dvGetBuf(item);
  const len = buf.length;
  let changed = false;

  if (k === KKeyDel) {
    let from, to;                                // inclusive range to drop
    if (hasSel) {
      from = Math.min(item.anchor, item.cursorPos);
      to = Math.max(item.anchor, item.cursorPos) - 1;
    } else if (shift) {
      // Shift-backspace is forward delete in Psion land
      if (item.cursorPos < len + 1) { from = item.cursorPos; to = from; }
    } else if (item.cursorPos > 1) {
      from = item.cursorPos - 1;
      to = from;
    }
    if (from !== undefined) {
      changed = dvEditorSetValue(item,
          buf.slice(0, from - 1) + buf.slice(to), from);
    }
    return true;
  }
  if (k >= 0x20 && k <= 0xFF) {
    const prevLen = dvGetBuf(item).length;
    changed = dvEditorInsert(item, String.fromCharCode(k));
    // DialogItemPartEditor:onEditorChanged growth (dialog.lua:814-822):
    // a part that just reached maxChars hands over to the next one.
    if (changed && item.type === "time") {
      dvTimeGrowthAdvance(item, prevLen);
    }
    return true;
  }
  if (k === KTabCharacter) {
    // Tab stops are not implemented, just the character (editor.lua:124);
    // the time parts reject it as non-numeric.
    changed = dvEditorInsert(item, "\t");
    return true;
  }
  if (k === KKeyLeftArrow || k === KKeyLeftArrow32) {
    if (hasSel && anchor === undefined) {
      changed = dvSetCursor(item, Math.min(item.anchor, item.cursorPos));
    } else {
      changed = dvSetCursor(item, item.cursorPos - 1, anchor);
    }
  } else if (k === KKeyRightArrow || k === KKeyRightArrow32) {
    if (hasSel && anchor === undefined) {
      changed = dvSetCursor(item, Math.max(item.anchor, item.cursorPos));
    } else {
      changed = dvSetCursor(item, item.cursorPos + 1, anchor);
    }
  } else if (k === KKeyPageLeft || k === KKeyPageLeft32) {
    changed = dvSetCursor(item, 1, anchor);
  } else if (k === KKeyPageRight || k === KKeyPageRight32) {
    changed = dvSetCursor(item, len + 1, anchor);
  } else {
    return false;
  }
  if (changed) dvRedraw();
  return true;
}

// DialogItemPartEditor:handleKeyPress (dialog.lua:903-920): the arrows
// switch parts (never move the caret inside one), Home/End are no-ops and
// everything else goes to the editor. Only the 32-bit forms are checked,
// like OpoLua's - our keycodes (evKeycodeFromDOM) are always 32-bit.
function dvTimeKey(item, k, mods) {
  if (k === KKeyLeftArrow32) {
    if (item.currentPart > 1) dvTimeSetPart(item, item.currentPart - 1);
    return true;
  }
  if (k === KKeyRightArrow32) {
    if (item.currentPart < item.parts.length) {
      dvTimeSetPart(item, item.currentPart + 1);
    }
    return true;
  }
  if (k === KKeyPageLeft32 || k === KKeyPageRight32) return true;
  return dvEditorKey(item, k, mods);
}

// DialogItemPartEditor:setPart (dialog.lua:750-761): validate the part
// being left (a failed check keeps the current part), then select the
// whole target part - setCursorPos(#value + 1, 1) - and recompose.
function dvTimeSetPart(item, idx) {
  if (!dlgValidateCurrentPart(item, dlgActive)) idx = item.currentPart;
  item.currentPart = idx;
  const part = item.parts[idx - 1];
  item.cursorPos = part.value.length + 1;
  item.anchor = 1;
  dlgTimeCompose(item);
  dvRedraw();
}

// DialogItemPartEditor:onEditorChanged growth (dialog.lua:814-822): when
// the part grew from maxChars - 1 to maxChars, commit it and move on (the
// last part just re-selects itself).
function dvTimeGrowthAdvance(item, prevLen) {
  const part = item.parts[item.currentPart - 1];
  if (part.maxChars && prevLen === part.maxChars - 1 &&
      part.value.length === part.maxChars) {
    dvTimeSetPart(item,
        item.currentPart < item.parts.length ? item.currentPart + 1
                                             : item.currentPart);
  }
}

// Focused item dispatch (dialog.lua:2387-2390: after the button group, the
// focussed item sees the key; nothing focussed -> unhandled).
function dvItemKey(a, k, mods) {
  if (!a || a.focus < 0 || a.focus >= a.def.items.length) return false;
  const item = a.def.items[a.focus];
  switch (item.type) {
    case "choice":
    case "checkbox": return dvChoiceKey(item, k, mods);
    case "time": return dvTimeKey(item, k, mods);
    case "edit": return dvEditorKey(item, k, mods);
  }
  return false;                          // dTEXT/separator: not focussable
}

// ----------------------------------------------------------------------------
// Frame pump. While a dialog is open the OPL code is awaiting DIALOG(), so
// no yield point runs - this loop is the dialog's event loop (OpoLua's
// DIALOG/processEvent cycle): composite every frame (cursor flash, gIPRINT
// auto-hide timer), and tick the popup's PAUSE(5)-equivalent close delay.
// Single-threaded: if a new dialog opens while this loop still runs, the
// loop keeps going (dlgActive is re-read each iteration) and dlgPumpOn
// stops a second one from starting.
// ----------------------------------------------------------------------------
let dlgPumpOn = false;

async function dlgStartPump() {
  if (dlgPumpOn) return;
  dlgPumpOn = true;
  try {
    while (dlgActive) {
      const p = dlgActive.popup;
      if (p && p.closeAt != null && gfxNow() >= p.closeAt) dvPopupFinish(p);
      flushGraphics();
      await new Promise(r => evRaf(r));
    }
  } finally {
    dlgPumpOn = false;
  }
}

// Popup draw styles (menu.lua DrawStyle; unfocussedHighlighted is menubar
// only and never produced by a dCHOICE popup)
const KPopStyleNormal = 0;
const KPopStyleHighlighted = 1;
const KPopStyleDismissing = 2;

const KKeyMenu = 4150;                 // const.lua KKeyMenu (menu key)

// ----------------------------------------------------------------------------
// Pen routing (DialogWindow:handlePointerEvent + View:capturePointer,
// dialog.lua:76-90, 218-246, 323-344, 385-393, 499-514, 750-760, 889-901,
// 1705-1719, 2185-2207, 2359-2371). evEmitPen calls this instead of evQueue
// while dlgActive is set: the dialog swallows foreign-window events (the
// DIALOG loop drops them - modal), and while a popup is open it takes the
// pen first (mPOPUPEx runs its own nested loop).
// ----------------------------------------------------------------------------
function dlgPointer(id, wx, wy, type) {
  const a = dlgActive;
  if (!a) return;
  if (a.popup) { dvPopupPointer(a.popup, id, wx, wy, type); return; }
  if (id !== a.win) return;             // modal: pen outside is discarded
  dvDialogPointer(a, wx, wy, type);
}

function dvDialogPointer(a, wx, wy, type) {
  if (a.capture) {                      // capturePointer: all events until pen-up
    const cap = a.capture;
    if (cap.kind === "title") dvTitlePointer(a, wx, wy, type);
    else if (cap.kind === "button") dvButtonCapture(a, cap, wx, wy, type);
    else if (cap.kind === "edit") dvEditCapture(a, cap, wx, wy, type);
    return;
  }
  const def = a.def, L = a.L;
  // Outside our rect: handlePointerEvent returns false and the DIALOG loop
  // drops the event - nothing to do (dialog.lua:2359-2371, 2431-2433).
  if (wx < 0 || wy < 0 || wx >= L.w || wy >= L.h) return;
  // subview order = add order: title, items, buttons (dialog.lua:2672-2693)
  if (L.title && dvPointIn(wx, wy, L.title.x, L.title.y, L.title.w, L.title.h)) {
    dvTitlePointer(a, wx, wy, type);
    return;
  }
  for (let i = 0; i < def.items.length; i++) {
    const item = def.items[i];
    if (dvPointIn(wx, wy, item.x, item.y, item.w, item.h)) {
      dvItemPointer(a, i, wx, wy, type);
      return;
    }
  }
  if (def.buttons) {
    for (const b of def.buttons) {
      if (dvPointIn(wx, wy, b.x, b.y, b.w, b.h)) {
        dvButtonPointer(a, b, wx, wy, type);
        return;
      }
    }
    // inside the button group but between buttons: consumed, no-op
    // (View:handlePointerEvent base behaviour)
  }
  // chrome / gaps: consumed, no-op
}

// DialogTitleBar:handlePointerEvent (dialog.lua:323-344). While captured
// the window follows the pen: gSETWIN(origin + delta) with pressedX kept in
// the pen-down's window coords means the origin ends up O0 + total pen
// delta (O2 = O0 + pen delta).
function dvTitlePointer(a, wx, wy, type) {
  if (a.capture && a.capture.kind === "title") {
    const ctx = contexts.get(a.win);
    if (ctx && a.titlePressed) {
      gUSE(a.win);
      gSETWIN(ctx.x + (wx - a.titlePressed.x), ctx.y + (wy - a.titlePressed.y));
    }
    if (type === KPointerType.up) {
      a.titlePressed = null;
      a.capture = null;
      dvRedraw();
    }
    return;
  }
  if (type === KPointerType.down && !a.titlePressed &&
      (a.def.flags & KDlgNoDrag) === 0) {
    a.titlePressed = { x: wx, y: wy };
    a.capture = { kind: "title" };
    dvRedraw();                          // pressed title = white fill
  }
}

function dvItemPointer(a, i, wx, wy, type) {
  const item = a.def.items[i];
  switch (item.type) {
    case "choice":
    case "checkbox": {
      // DialogChoiceList:handlePointerEvent: only pen-down acts; the arrow
      // zones were recorded by the last draw (leftArrowX/rightArrowX).
      if (type !== KPointerType.down) return;
      if (a.focus !== i) dvMoveFocus(a, i);
      if (wx >= item.leftArrowX && wx < item.leftArrowX + KDlgChoiceArrowSize) {
        item.index = dvWrapIndex(item.index - 1, item.choices.length);
        dvRedraw();
      } else if (wx >= item.leftArrowX + KDlgChoiceArrowSize &&
                 wx < item.rightArrowX) {
        dvPopupOpen(item);               // click the list itself
      } else if (wx >= item.rightArrowX &&
                 wx < item.rightArrowX + KDlgChoiceArrowSize) {
        item.index = dvWrapIndex(item.index + 1, item.choices.length);
        dvRedraw();
      }
      return;
    }
    case "edit": {
      // DialogItemEdit:handlePointerEvent: focus, place the caret, capture
      // (drag extends the selection - dvEditCapture).
      if (type !== KPointerType.down) return;
      if (a.focus !== i) dvMoveFocus(a, i);
      if (wx >= item.x + item.promptWidth) {
        dvSetCursor(item, dvPosToCharPos(item, wx));   // collapse
        a.capture = { kind: "edit", item };
        dvRedraw();
      }
      return;
    }
    case "time": {
      // DialogItemPartEditor:handlePointerEvent (dialog.lua:889-901):
      // pen-down takes focus, then hit-tests the part slots recorded by
      // the last draw and selects the whole hit part (setPart). No
      // capture: the part editor does not drag-select. The hit-test runs
      // even when the focus move was refused (canLoseFocus), like OPO.
      if (type !== KPointerType.down) return;
      if (a.focus !== i) dvMoveFocus(a, i);
      for (let p = 0; p < item.parts.length; p++) {
        const part = item.parts[p];
        if (part.startx != null &&
            wx >= part.startx && wx < part.startx + part.width) {
          dvTimeSetPart(item, p + 1);
          break;
        }
      }
      return;
    }
    default:
      // DialogItemText: pen-down takes focus when selectable; consumed
      // either way (dialog.lua:385-393)
      if (type === KPointerType.down && a.focus !== i && dvIsFocussable(item)) {
        dvMoveFocus(a, i);
      }
      return;
  }
}

// DialogItemEdit:posToCharPos (dialog.lua:464-474): smallest caret position
// whose text width reaches the pen x (clamped to len+1).
function dvPosToCharPos(item, x) {
  const tx = x - item.x - KDlgEditTextSpace - item.promptWidth;
  const buf = dvGetBuf(item);
  let result = 1;
  while (gTWIDTH(buf.slice(0, result), item.fontId).w < tx) {
    result++;
    if (result >= buf.length + 1) break;
  }
  return result;
}

// Captured edit drag: keep the anchor so the selection extends (editor.lua
// setCursorPos(pos, anchor)); pen-up releases the capture.
function dvEditCapture(a, cap, wx, wy, type) {
  const item = cap.item;
  if (dvSetCursor(item, dvPosToCharPos(item, wx), item.anchor)) dvRedraw();
  if (type === KPointerType.up) a.capture = null;
}

function dvButtonPointer(a, b, wx, wy, type) {
  // Button:handlePointerEvent (dialog.lua:2185-2207): pen-down presses and
  // captures; drag/up are handled by dvButtonCapture.
  if (type !== KPointerType.down) return;
  b.pressed = true;
  dvRedraw();
  a.capture = { kind: "button", b };
}

function dvButtonCapture(a, cap, wx, wy, type) {
  const b = cap.b;
  const inside = dvPointIn(wx, wy, b.x, b.y, b.w, b.h);
  if (type === KPointerType.up) a.capture = null;
  if (inside && type === KPointerType.up) {
    b.pressed = false;
    dvRedraw();
    dlgPress(b);                         // may close the dialog: do it last
    return;
  }
  if (inside !== b.pressed) {
    b.pressed = inside;
    dvRedraw();
  }
}

// ----------------------------------------------------------------------------
// Choice popup (menu.lua, Series 5 path): state machine instead of
// mPOPUPEx's nested event loop. No menu scrollbar (scrollbar.lua not
// ported - decision): tall popups clamp to the screen and their content
// clips at the window edge; moveSelectionTo still scrolls the content.
// ----------------------------------------------------------------------------

// MenuPane.new (menu.lua:325-555), popup + Series 5 branch. Called with
// the dCHOICE item; values are the choices (key = nil -> 0, no shortcuts).
function dvPopupOpen(item) {
  const a = dlgActive;
  if (!a || a.popup) return;
  gUSE(a.win);
  const saved = saveGraphicsState();     // mPOPUPEx:759-760
  const menuFont = KDlgFontArialNormal15; // DeviceInfo.defaultFont (S5)
  const textHeight = gTWIDTH("", menuFont).charh;
  const lineHeight = textHeight + KPopMarginTop + KPopMarginBottom;  // 19
  let maxTextWidth = 20;                  // menu.lua:434 minimum
  let off = KPopContentOffset;            // first item sits 2px down
  const items = [];
  for (const choice of item.choices) {
    const w = gTWIDTH(choice, menuFont).w;
    if (w > maxTextWidth) maxTextWidth = w;
    items.push({
      text: choice, key: 0, contentOffset: off,
      h: lineHeight, lineAfter: false, submenu: null,
    });
    off = off + lineHeight;
  }
  // no shortcuts in a dCHOICE popup -> maxShortcutTextWidth = 0
  const contentWidth = KPopMarginLeft + maxTextWidth + KPopMarginRight;
  let w = Math.min(contentWidth + KPopInsetLeft + KPopInsetRight, SCREEN_W);
  let h = KPopInsetTop + off + KPopInsetBottom;
  // Clamp to the screen WITHOUT a scrollbar (decision). The arithmetic
  // OpoLua uses here: contentOffset starts at 2, so 12 items need
  // 12*19 + 10 (insets) + 2 (offset) = 240px - the bare item block alone
  // would be 12*19 + 10 = 238px, i.e. 238-vs-240 with the leading gap;
  // the 13th item (259px total) would make OpoLua attach scrollbar.lua.
  if (h > SCREEN_H) h = SCREEN_H;
  // mPOPUPEx(x, y, KMPopupPosTopLeft, ...): screen coords of the choice
  // list's content origin, then fit on screen (menu.lua:518-537)
  const dctx = contexts.get(a.win);
  let x = Math.max(0, dctx.x + item.x + item.promptWidth);
  let y = Math.max(0, dctx.y + item.y);
  if (x + w > SCREEN_W) x = SCREEN_W - w;
  if (y + h + KPopShadowHeight > SCREEN_H) {
    y = Math.max(0, SCREEN_H - h - KPopShadowHeight);
  }
  const win = gCREATE(x, y, w, h, false, KDlgCreateFlags);
  const p = {
    win, saved, item, items, w, h, contentWidth, lineHeight,
    menuFont,
    insetTop: KPopInsetTop, insetLeft: KPopInsetLeft,
    insetBottom: KPopInsetBottom,
    borderLeft: KPopBorder, borderTop: KPopBorder,
    margin: { top: KPopMarginTop, left: KPopMarginLeft },
    contentOffset: 0,                    // scroll position (no scrollbar)
    selected: 1,                         // MenuPane.new: pane.selected = 1
    seenPointerDown: false,              // runMenuEventLoop:771
    closeAt: null, result: 0,
  };
  a.popup = p;
  dvPopupDraw(p);
  dvPopupMoveTo(p, item.index);          // mPOPUPEx init highlight
  gUSE(p.win);
  gVISIBLE(true);
}

// MenuPane:drawPosForContentOffset (menu.lua:283-285)
function dvPopupDrawPos(p, yoffset) {
  return p.insetTop + (yoffset - p.contentOffset);
}

function dvPopupVisHeight(p) {
  return p.h - p.insetTop - p.insetBottom;   // MenuPane:visibleContentHeight
}

// MenuPane:drawItem (menu.lua:86-167), Series 5 path: no lineAfter items,
// no dimmed/symbol/shortcut/submenu branches (all keyed off item.key).
function dvPopupDrawItem(p, i, style) {
  const item = p.items[i - 1];
  gUSE(p.win);
  const y = dvPopupDrawPos(p, item.contentOffset);
  gAT(p.insetLeft, y);
  black();
  const highlighted = style === KPopStyleHighlighted;
  // S5: highlighted fills with the current (black) ink, normal clears to
  // the window background (fillMode = isSeries3 or not highlighted -> Clear)
  gFILL(p.contentWidth, p.lineHeight, highlighted ? 0 : 1);
  if (style === KPopStyleDismissing) {
    // menu.lua:109 passes the inset TABLE to gAT - a typo for inset.left,
    // which is what runs here (the table would be an error in Lua).
    gAT(p.insetLeft, y);
    black();
    gBOX(p.contentWidth, p.lineHeight);
  }
  if (highlighted) white();
  gAT(p.insetLeft + p.margin.left, y + p.margin.top);
  gFONT(p.menuFont);
  drawText(item.text);
}

// MenuPane:drawBorder (menu.lua:67-84), Series 5 branch: black box, the
// 0x94 frame, then two clear patches over the top/bottom border rows.
function dvPopupDrawBorder(p) {
  gUSE(p.win);
  black();
  gAT(0, 0);
  gBOX(p.w, p.h);
  gMOVE(1, 1);
  gXBORDER(2, 0x94, p.w - 2, p.h - 2);
  const nonBorderInset = p.insetLeft - p.borderLeft;      // 5 - 4 = 1
  const fillWidth = nonBorderInset + p.contentWidth;
  gAT(p.borderLeft, p.borderTop);
  gFILL(fillWidth, nonBorderInset, 1);                   // KgModeClear
  gAT(p.borderLeft, p.h - p.insetTop);
  gFILL(fillWidth, nonBorderInset, 1);
}

// MenuPane:draw (menu.lua:42-65) without the scrollbar branch.
function dvPopupDraw(p) {
  gUSE(p.win);
  const topGap = p.items[0].contentOffset - p.contentOffset;
  if (topGap > 0) {
    gAT(p.insetLeft, p.insetTop);
    gFILL(p.contentWidth, topGap, 1);                    // KgModeClear
  }
  // no scrollbar -> itemAtLeastPartiallyVisible is always true (menu.lua:
  // 178-180); items scrolled out of view draw outside the window and are
  // clipped by it, like EPOC's window clipping.
  for (let i = 1; i <= p.items.length; i++) {
    dvPopupDrawItem(p, i,
        i === p.selected ? KPopStyleHighlighted : KPopStyleNormal);
  }
  dvPopupDrawBorder(p);
}

// MenuPane:moveSelectionTo (menu.lua:199-238): wraps0 -> last / past the
// end -> 1, scrolls contentOffset only when the target would leave the
// visible area (works with no scrollbar; the scrollbar trample-guard is
// skipped because there is no scrollbar).
function dvPopupMoveTo(p, i) {
  if (i === p.selected) return;
  const n = p.items.length;
  if (i === 0) i = n;
  else if (i != null && i > n) i = 1;
  const visHeight = dvPopupVisHeight(p);
  let newOffset = p.contentOffset;
  const item = i != null ? p.items[i - 1] : null;
  if (item && item.contentOffset < p.contentOffset) {
    newOffset = item.contentOffset;
  } else if (item && item.contentOffset + item.h > p.contentOffset + visHeight) {
    newOffset = Math.max(0, item.contentOffset + item.h - visHeight);
  }
  if (newOffset === p.contentOffset) {
    if (p.selected != null) dvPopupDrawItem(p, p.selected, KPopStyleNormal);
    p.selected = i;
    if (p.selected != null) dvPopupDrawItem(p, p.selected, KPopStyleHighlighted);
  } else {
    p.selected = i;
    p.contentOffset = newOffset;
    dvPopupDraw(p);
  }
}

// MenuPane:choose (menu.lua:246-263): dismissing style, then PAUSE(5) -
// our closeAt delay is applied by the pump, and the index is written back
// when the popup actually closes (displayPopupMenu:1797-1799).
function dvPopupChoose(p, i) {
  if (i == null) return;
  dvPopupDrawItem(p, i, KPopStyleDismissing);
  flushGraphics();                       // OpoLua: gUPDATE() before PAUSE
  p.result = i;
  p.closeAt = gfxNow() + KPopCloseDelay;
}

// Close the popup window and restore the dialog's graphics state
// (mPOPUPEx:770-772: gCLOSE then restoreGraphicsState).
function dvPopupDestroy(p) {
  if (contexts.has(p.win)) gCLOSE(p.win);
  if (p.saved && contexts.has(p.saved.id)) restoreGraphicsState(p.saved);
}

// Immediate close with no selection (Esc, pen-up outside, foreign pen).
function dvPopupClose(p) {
  const a = dlgActive;
  dvPopupDestroy(p);
  if (a) {
    a.popup = null;
    dvRedraw();
  }
  flushGraphics();
}

// Delayed close after a choose (pump ticks this when closeAt is reached).
function dvPopupFinish(p) {
  const a = dlgActive;
  const result = p.result;
  dvPopupDestroy(p);
  if (!a) return;
  a.popup = null;
  if (result > 0) {
    p.item.index = result;
    p.item.cursorPos = 1;                // DialogChoiceList:setIndex:1793
  }
  dvRedraw();
}

// runMenuEventLoop (menu.lua:560-646) key table for a bare popup: no
// menubar, no submenus, empty shortcuts map (dCHOICE items carry key 0, so
// the k<=26 / 0x200 shortcut branches can never match). Every key is
// consumed; while closeAt is pending (the PAUSE(5) window) all keys are
// swallowed - OpoLua queues them for the dialog, we drop them (documented
// simplification).
function dvPopupKey(p, k) {
  if (p.closeAt != null) return true;
  const n = p.items.length;
  const sel = p.selected != null ? p.selected : 1;
  if (k === KKeyUpArrow32) {
    dvPopupMoveTo(p, sel - 1);
  } else if (k === KKeyDownArrow32) {
    dvPopupMoveTo(p, sel + 1);
  } else if (k === KKeyLeftArrow32 || k === KKeyRightArrow32) {
    // no submenu / menubar to move along (menu.lua:587-597): no-op
  } else if (k === KKeyPageUp32) {
    let target = p.items[sel - 1].contentOffset - dvPopupVisHeight(p);
    let idx = sel;
    while (idx > 1 && p.items[idx - 1].contentOffset > target) idx--;
    dvPopupMoveTo(p, idx);
  } else if (k === KKeyPageDown32) {
    let target = p.items[sel - 1].contentOffset + dvPopupVisHeight(p);
    let idx = sel;
    while (idx < n && p.items[idx - 1].contentOffset < target) idx++;
    dvPopupMoveTo(p, idx);
  } else if (k === KKeyPageLeft32) {
    dvPopupMoveTo(p, 1);
  } else if (k === KKeyPageRight32) {
    dvPopupMoveTo(p, n);
  } else if (k === KKeyEsc || k === KKeyMenu) {
    dvPopupClose(p);
  } else if (k === KKeyEnter) {
    if (p.selected != null) dvPopupChoose(p, p.selected);
  }
  return true;
}

// runMenuEventLoop pointer path (menu.lua:604-645) for a bare popup.
// Foreign window (the dialog, or anything else): swallow events until the
// first pen-down has been seen (that hides the opening gesture's pen-up),
// then dismiss - OpoLua's `else result = 0`.
function dvPopupPointer(p, id, wx, wy, type) {
  if (p.closeAt != null) return;         // dismissing: ignore
  if (id !== p.win) {
    if (!p.seenPointerDown) {
      if (type === KPointerType.down) p.seenPointerDown = true;
      return;
    }
    dvPopupClose(p);
    return;
  }
  let idx = null;
  if (wx >= 0 && wx < p.w && wy >= 0 && wy < p.h) {
    // last item whose drawPos is at or above the pen (menu.lua:626-631);
    // note a pen-up in the bottom inset therefore lands on the LAST item,
    // exactly like the original loop.
    idx = p.items.length;
    while (idx >= 1 && wy < dvPopupDrawPos(p, p.items[idx - 1].contentOffset)) {
      idx--;
      if (idx === 0) idx = null;
    }
  }
  dvPopupMoveTo(p, idx);
  if (type === KPointerType.up) {
    if (idx == null) {
      dvPopupClose(p);                   // pen-up outside: always dismiss
    } else {
      dvPopupChoose(p, idx);
    }
  }
}
