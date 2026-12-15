/* ============================================================================
 * TRDLsim webport - js/parser.js
 *
 * Translation of PARSER.OPP. Written by AI via opencode
 * (agent: opencode/mimo-v2.6-flash-free).
 * Source: PARSER.OPP (tomvand's OPL).
 * Reference for OPL semantics: OpoLua
 *   https://github.com/inseven/opolua/blob/main/LICENSE (MIT) - behaviour
 *   translated, not copied.
 * NAMING: OPL file$ (path) + file% (handle) both drop to `file` - the path
 * local is `file`, the handle is `fileHandle` (openpanel/parsepanel procs).
 * getnextargument returns {arg, txt} (by-ref pair -> return object):
 *   ({arg, txt} = getnextargument(txt));
 * ONERR pattern: oplOnerr armed with a no-op before try, `return` on the
 * normal path inside try, catch -> onerrCatch(e) (rethrows when the region
 * is closed), parseerr body after the catch (async: await GET, STOP).
 * VAL throws on non-numeric args -> caught by ONERR (same as OPL).
 * ttpath$(32,255) -> Array(33) (1-based). INCLUDE handles nested .sub via
 * mainfile (one level only, as OPL). v01 SIZE keeps the source's LEN-8
 * quirk (dead path: only pre-v0.2 panels). initialisepanel runs init.ttb
 * via processmessage once routeserver landed (called from TRDLsim); it
 * leaks the file handle like the OPL source (listed as a latent bug).
 * License: MIT (c) tomvand
 * ========================================================================== */

function getnextargument(str) {
  let arg;
  const pos = LOC(str, ",");
  if (pos === 0) {
    arg = str;
    str = "";
  } else {
    arg = LEFT$(str, pos - 1);
    str = RIGHT$(str, LEN(str) - pos);
  }

  while (LEFT$(arg, 1) === " ") {
    arg = RIGHT$(arg, LEN(arg) - 1);
  }
  while (RIGHT$(arg, 1) === " ") {
    arg = LEFT$(arg, LEN(arg) - 1);
  }

  return { arg: arg, txt: str };
}

async function openpanel() {
  let file = "", k;
  let choice = 0;                  // LOCAL choice%
  // faithful/modern chooser (user spec 2026-11-28): LOCAL variantChoice%
  // on the panel dialog itself; index 1 = Modern (the default), 2 =
  // Faithful. Applied once via applyPortVariant after the dialog - the
  // chooser dialog itself renders before any choice (modern palette), and
  // the game locks the choice at panel load.
  let variantChoice = 1;
  let temp, txt, i;
  const ttpath = new Array(33).fill("");   // ttpath$(32,255), 1-based
  let starttime;
  let ret, fileHandle;

  // file="D:\programmas\TRDLsim\PANEL\*.pnl"
  // The EPOC file chooser is not ported (user decision 2026-11-28): pick
  // the panel from the glob matches as a plain choice list, labels = the
  // full paths (basenames can collide), writeback = the chosen path.
  file = "D:\\programmas\\TRDLsim\\PANEL\\*.pnl";
  const panelPaths = dlgCollectFiles("D:\\programmas\\TRDLsim\\PANEL\\", "*.pnl");
  dINIT("Load panel...", 8);
  dCHOICE(1, v => { file = panelPaths[v - 1]; }, "File", panelPaths.join(","));
  dCHOICE(variantChoice, v => { variantChoice = v; }, "Version",
          "Modern,Faithful");
  dBUTTONS("OK", 13 + 512, "Cancel", -27);
  k = await DIALOG();

  if (k === 0) {
    STOP();
  }
  applyPortVariant(variantChoice);

  file = LEFT$(file, LEN(file) - 4);

  // Generate route path
  // trim for '\'
  PanelDir = file;
  while (RIGHT$(PanelDir, 1) !== "\\") {
    PanelDir = LEFT$(PanelDir, LEN(PanelDir) - 1);
  }
  fRoute = PanelDir + "route\\";

  // Zoek beschikbare timetables
  temp = DIR$(PanelDir + "timetable\\");
  txt = "";
  i = 0;
  while (temp !== "" && i < 32) {
    ttpath[i + 1] = temp;
    temp = RIGHT$(temp, LEN(temp) - LEN(PanelDir + "timetable\\"));
    txt += temp + ",";

    temp = DIR$("");
    i += 1;
  }
  txt = LEFT$(txt, LEN(txt) - 1);

  starttime = INT(11.5 * 3600);

  dINIT("Select timetable...", 8);
  dCHOICE(choice, v => { choice = v; }, "Timetable", txt);
  dCHOICE(dayofwk, v => { dayofwk = v; }, "Day",
          "Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday,Special");
  dTIME(starttime, v => { starttime = v; }, "Start time", 8, 0, 86399);
  dBUTTONS("OK", 13 + 512, "Cancel", -27);
  k = await DIALOG();

  ttDir = ttpath[choice];
  time = starttime;

  if (k === 0) {
    STOP();
  }

  gUSE(panel_window);
  gVISIBLE(false);
  BUSY("Loading panel...", 3);

  // Selecteer goede parser
  ret = IOOPEN(v => { fileHandle = v; }, file + ".pnl", 0x0000 | 0x0020 | 0x0400);
  ret = IOREAD(fileHandle, v => { txt = v; }, 255);
  ret = IOCLOSE(fileHandle);
  if (UPPER$(txt) === "TRDLSIM V0.2") {
    // v0.2 versie
    await parsepanel_v02(file);
  } else {
    // v0.1 versie
    await parsepanel_v01(file);
  }

  await linkallobjects();
  BUSY(null);
  gVISIBLE(true);
}

async function parsepanel_v02(file) {
  // File variables
  let ret, fileHandle;
  // Line variables
  let txt = "", arg = "", command = "";
  // Object variabelen
  let lasttype;
  let c = null, j = null, s = null;
  // Tijdelijke variabelen
  let x, y;
  let locname = "", platfname = "", subname, subdir;
  let msg = "", align, style;
  let i, num;
  // Misc variables
  let offsetX = 0, offsetY = 0;
  let line_number;
  let errors;
  let mainfile;
  let PanelDir;

  // Initialising
  offsetX = 0;
  offsetY = 0;
  mainfile = -1;
  gUSE(panel_window);
  oplOnerr = () => {};              // ONERR parseerr::

  try {
    // Find the panel path
    // trim for '\'
    PanelDir = file;
    while (RIGHT$(PanelDir, 1) !== "\\") {
      PanelDir = LEFT$(PanelDir, LEN(PanelDir) - 1);
    }

    ret = IOOPEN(v => { fileHandle = v; }, file + ".pnl", 0x0000 | 0x0020 | 0x0400);
    line_number = 1;
    globalThis.__pcLine = line_number;   // tooling hook: tools/panelcheck.js
    errors = 0;

    PRINT("Loading panel...");

    // Read file
    do {
      globalThis.__pcLine = line_number; // (same hook; keeps report in sync)
      // Read line
      ret = IOREAD(fileHandle, v => { txt = v; }, 255);
      if (ret < 0) {
        if (ret === -36 && mainfile !== -1) {
          IOCLOSE(fileHandle);
          fileHandle = mainfile;
          mainfile = -1;
          continue;
        } else {
          break;
        }
      }
      if (txt === "") {
        continue;
      }
      // Trim line
      while (LEFT$(txt, 1) === " " || LEFT$(txt, 1) === "\t") {
        txt = RIGHT$(txt, LEN(txt) - 1);
      }
      while (RIGHT$(txt, 1) === " " || RIGHT$(txt, 1) === "\t") {
        txt = LEFT$(txt, LEN(txt) - 1);
      }
      // Read command
      x = LOC(txt, " ");
      if (x !== 0) {
        command = UPPER$(LEFT$(txt, x - 1));
        txt = RIGHT$(txt, LEN(txt) - x);
      } else {
        command = txt;
        txt = "";
      }

      // Parse line
      if (command === "SIZE") {
        // Nieuwe bmp met gegeven maten
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg);
        gSETWIN(0, 0, x * TILE_WIDTH, y * TILE_HEIGHT);
        //
        lasttype = TYPE_NONE;

      } else if (command === "CIRCUIT") {
        // Nieuw circuit
        c = createcircuit(txt, "", "", 100, 40);
        lasttype = TYPE_CIRCUIT;

      } else if (command === "UP" || command === "U") {
        if (lasttype !== TYPE_CIRCUIT) {
          PRINT(CHR$(7));
          PRINT("Invalid: UP command without circuit!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          c.connect_name[DIR_UP] = txt;
        }

      } else if (command === "DN" || command === "D" || command === "DOWN") {
        if (lasttype !== TYPE_CIRCUIT) {
          PRINT(CHR$(7));
          PRINT("Invalid: DN command without circuit!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          c.connect_name[DIR_DN] = txt;
        }

      } else if (command === "LEN" || command === "LENGTH") {
        if (lasttype === TYPE_CIRCUIT) {
          c.length = VAL(txt);
        } else if (lasttype === TYPE_JUNCTION) {
          j.length = VAL(txt);
        } else {
          PRINT(CHR$(7));
          PRINT("Invalid: LENGTH command without circuit or junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        }

      } else if (command === "LIM" || command === "LIMIT" || command === "SPEEDLIM" || command === "SPEEDLIMIT") {
        if (lasttype === TYPE_CIRCUIT) {
          c.speedlim = VAL(txt);
        } else if (lasttype === TYPE_JUNCTION) {
          j.speedlim = VAL(txt);
        } else {
          PRINT(CHR$(7));
          PRINT("Invalid: LIMIT command without circuit or junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        }

      } else if (command === "DIRCHANGE") {
        if (lasttype !== TYPE_CIRCUIT) {
          PRINT(CHR$(7));
          PRINT("Invalid: DIRCHANGE command without circuit!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          c.dirchange = 1;
        }

      } else if (command === "DIRLOCK") {
        if (lasttype !== TYPE_CIRCUIT) {
          PRINT(CHR$(7));
          PRINT("Invalid: DIRLOCK command without circuit!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          c.dirlock_name = txt;
        }

      } else if (command === "ELEMENT" || command === "EL" || command === "E") {
        if (lasttype !== TYPE_CIRCUIT) {
          PRINT(CHR$(7));
          PRINT("Invalid: ELEMENT command without circuit!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          ({arg, txt} = getnextargument(txt));
          x = VAL(arg) + offsetX;
          ({arg, txt} = getnextargument(txt));
          y = VAL(arg) + offsetY;
          ({arg, txt} = getnextargument(txt));
          addelementtocircuit(c, x, y, VAL(arg));
        }

      } else if (command === "HELEMENTS" || command === "HE") {
        if (lasttype !== TYPE_CIRCUIT) {
          PRINT(CHR$(7));
          PRINT("Invalid: HELEMENTS command without circuit!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          ({arg, txt} = getnextargument(txt));
          i = VAL(arg) + offsetX;
          ({arg, txt} = getnextargument(txt));
          num = VAL(arg) + offsetX;
          ({arg, txt} = getnextargument(txt));
          y = VAL(arg) + offsetY;
          while (i <= num) {
            addelementtocircuit(c, i, y, 3);
            i += 1;
          }
        }

      } else if (command === "PLATFORM") {
        if (lasttype !== TYPE_CIRCUIT) {
          PRINT(CHR$(7));
          PRINT("Invalid: PLATFORM command without circuit!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          ({arg, txt} = getnextargument(txt));
          locname = arg;
          ({arg, txt} = getnextargument(txt));
          platfname = arg;
          ({arg, txt} = getnextargument(txt));
          subname = arg;
          ({arg, txt} = getnextargument(txt));
          if (UPPER$(arg) === "D" || UPPER$(arg) === "DN" || UPPER$(arg) === "DOWN") {
            subdir = DIR_DN;
          } else if (UPPER$(arg) === "U" || UPPER$(arg) === "UP") {
            subdir = DIR_UP;
          } else if (UPPER$(arg) === "B" || UPPER$(arg) === "BOTH") {
            subdir = DIR_BOTH;
          } else {
            subdir = DIR_NONE;
          }
          createplatform(locname, platfname, subname, subdir, c);
        }

      } else if (command === "JUNCTION") {
        j = createjunction(txt, "", "", "", DIR_UP, 50, 40, JN_DIR_NOR, 0.2, -1, -1, 0, "");
        lasttype = TYPE_JUNCTION;

      } else if (command === "BASE") {
        if (lasttype !== TYPE_JUNCTION) {
          PRINT(CHR$(7));
          PRINT("Invalid: BASE command without junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          j.connect_name[JN_DIR_BASE] = txt;
        }

      } else if (command === "NOR") {
        if (lasttype !== TYPE_JUNCTION) {
          PRINT(CHR$(7));
          PRINT("Invalid: NOR command without junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          j.connect_name[JN_DIR_NOR] = txt;
        }

      } else if (command === "ALT") {
        if (lasttype !== TYPE_JUNCTION) {
          PRINT(CHR$(7));
          PRINT("Invalid: ALT command without junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          j.connect_name[JN_DIR_ALT] = txt;
        }

      } else if (command === "BASEDIR") {
        if (lasttype !== TYPE_JUNCTION) {
          PRINT(CHR$(7));
          PRINT("Invalid: BASEDIR command without junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          if (UPPER$(txt) === "U" || UPPER$(txt) === "UP") {
            j.basedir = DIR_UP;
          } else if (UPPER$(txt) === "D" || UPPER$(txt) === "DN" || UPPER$(txt) === "DOWN") {
            j.basedir = DIR_DN;
          } else {
            PRINT(CHR$(7));
            PRINT(txt + " is not a valid direction!");
            errors += 1;
          }
        }

      } else if (command === "SPEED") {
        if (lasttype !== TYPE_JUNCTION) {
          PRINT(CHR$(7));
          PRINT("Invalid: SPEED command without junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          if (VAL(txt) !== 0) {
            j.dirspeed = 1.0 / VAL(txt);
          } else {
            j.dirspeed = 100;
          }
        }

      } else if (command === "POS" || command === "POSITION") {
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg) + offsetY;
        if (lasttype === TYPE_JUNCTION) {
          j.x = x;
          j.y = y;
        } else if (lasttype === TYPE_SIGNAL) {
          s.x = x;
          s.y = y;
        } else {
          PRINT(CHR$(7));
          PRINT("Invalid: POS command without junction or signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        }

      } else if (command === "SPRITE") {
        if (lasttype === TYPE_JUNCTION) {
          j.sprite = VAL(txt);
        } else if (lasttype === TYPE_SIGNAL) {
          s.sprite = VAL(txt);
        } else {
          PRINT(CHR$(7));
          PRINT("Invalid: SPRITE command without junction or signal");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        }

      } else if (command === "PAIR") {
        if (lasttype === TYPE_JUNCTION) {
          j.pair_name = txt;
        } else {
          PRINT(CHR$(7));
          PRINT("Invalid: PAIR command without junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        }

      } else if (command === "SINGLESLIP") {
        if (lasttype === TYPE_JUNCTION) {
          j.slip_name = txt;
        } else {
          PRINT(CHR$(7));
          PRINT("Invalid: SINGLESLIP command without junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        }

      } else if (command === "PAIR_ASYM") {
        if (lasttype === TYPE_JUNCTION) {
          j.pair_asym = 1;
        } else {
          PRINT(CHR$(7));
          PRINT("Invalid: PAIR_ASYM command without junction!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        }

      } else if (command === "SIGNAL") {
        s = createsignal(txt, DIR_UP, c.name, SIG_TYPE_AUTO, -1, -1, 0, -1, -1, TEXT_ALIGN_LEFT);
        lasttype = TYPE_SIGNAL;

      } else if (command === "DIR" || command === "DIRECTION") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: DIR command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          if (UPPER$(txt) === "U" || UPPER$(txt) === "UP") {
            s.dir = DIR_UP;
          } else if (UPPER$(txt) === "D" || UPPER$(txt) === "DN" || UPPER$(txt) === "DOWN") {
            s.dir = DIR_DN;
          } else {
            PRINT(CHR$(7));
            PRINT(txt + " is not a valid direction!");
            PRINT("   '" + command + " " + txt + "'");
            errors += 1;
          }
        }

      } else if (command === "TYPE") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: TYPE command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          if (UPPER$(txt) === "A" || UPPER$(txt) === "AUT" || UPPER$(txt) === "AUTO") {
            s.type = SIG_TYPE_AUTO;
            s.state = SIG_STATE_ACTIVE;
          } else if (UPPER$(txt) === "M" || UPPER$(txt) === "MAN" || UPPER$(txt) === "MANUAL") {
            s.type = SIG_TYPE_MAN;
            s.state = SIG_STATE_OFF;
          } else {
            PRINT(CHR$(7));
            PRINT(txt + " is not a valid signal type!");
            PRINT("   '" + command + " " + txt + "'");
            errors += 1;
          }
        }

      } else if (command === "LINK") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: LINK command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          s.link_name = txt;
        }

      } else if (command === "BERTH") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: BERTH command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          ({arg, txt} = getnextargument(txt));
          s.berthx = VAL(arg) + offsetX;
          ({arg, txt} = getnextargument(txt));
          s.berthy = VAL(arg) + offsetY;
          ({arg, txt} = getnextargument(txt));
          if (UPPER$(arg) === "L" || UPPER$(arg) === "LEFT") {
            s.berthalign = TEXT_ALIGN_LEFT;
          } else if (UPPER$(arg) === "R" || UPPER$(arg) === "RIGHT") {
            s.berthalign = TEXT_ALIGN_RIGHT;
          } else {
            PRINT(CHR$(7));
            PRINT(txt + " is not a valid alignment!");
            PRINT("   '" + command + " " + txt + "'");
            errors += 1;
          }
        }

      } else if (command === "BERTHNAME") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: BERTHNAME command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          ({arg, txt} = getnextargument(txt));
          s.berthgroup = arg;
          ({arg, txt} = getnextargument(txt));
          s.berthname = arg;
        }

      } else if (command === "BERTHAPPROACH") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: BERTHAPPROACH command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          s.berthapproachname = txt;
        }

      } else if (command === "ROUTE") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: ROUTE command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          s.route = UPPER$(txt);
        }

      } else if (command === "ROUTE_THROUGH") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: ROUTE_THROUGH command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          s.route_through = 1;
        }

      } else if (command === "ROUTE_UNPROTECTED") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: ROUTE_UNPROTECTED command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          s.route_unprotected = 1;
        }

      } else if (command === "ROUTE_AUTO") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: ROUTE_AUTO command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          s.route_auto = 1;
        }

      } else if (command === "BUFFER") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: BUFFER command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          s.type = SIG_TYPE_BUFFER;
        }

      } else if (command === "PORTAL") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: PORTAL command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          s.type = SIG_TYPE_PORTAL;
        }

      } else if (command === "UNPROTECTED") {
        if (lasttype !== TYPE_SIGNAL) {
          PRINT(CHR$(7));
          PRINT("Invalid: UNPROTECTED command without signal!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        } else {
          s.type = SIG_TYPE_UNPROTECTED;
        }

      } else if (command === "SYMBOL") {
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        drawsymbol(x, y, VAL(arg));

      } else if (command === "TEXT") {
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        msg = arg;
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "L" || UPPER$(arg) === "LEFT") {
          align = TEXT_ALIGN_LEFT;
        } else if (UPPER$(arg) === "R" || UPPER$(arg) === "RIGHT") {
          align = TEXT_ALIGN_RIGHT;
        } else {
          align = TEXT_ALIGN_CENTER;
        }
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "I" || UPPER$(arg) === "INV" || UPPER$(arg) === "INVERTED") {
          style = TEXT_STYLE_INVERTED;
        } else {
          style = TEXT_STYLE_NORMAL;
        }
        drawtext4x8(msg, x, y, align, style);

      } else if (command === "OFFSET") {
        ({arg, txt} = getnextargument(txt));
        offsetX = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        offsetY = VAL(arg);

      } else if (command === "VIEW") {
        ({arg, txt} = getnextargument(txt));
        num = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg);
        viewpresets[num * 2 + 1] = x + offsetX;
        viewpresets[num * 2 + 2] = y + offsetY;

      } else if (command === "INCLUDE") {
        if (mainfile === -1) {
          mainfile = fileHandle;
          ret = IOOPEN(v => { fileHandle = v; }, PanelDir + txt + ".sub", 0x0000 | 0x0020 | 0x0400);
          if (ret !== 0) {
            PRINT(CHR$(7));
            PRINT("Error opening '" + txt + ".sub'! (Error code " + NUM$(ret, 3) + ")");
            errors += 1;
            fileHandle = mainfile;
            mainfile = -1;
          } else {
            PRINT(" ");
            PRINT(txt + ".sub:");
            PRINT(" ");
          }
        } else {
          PRINT(CHR$(7));
          PRINT("Invalid: nesting subpanels is not allowed!");
          PRINT("   '" + command + " " + txt + "'");
          errors += 1;
        }

      } else if (LEFT$(command, 1) === "!") {
        // print comment
        PRINT(RIGHT$(UPPER$(command + " " + txt), LEN(command + txt)));

      } else if (LEFT$(command, 1) === ";" || command === "TRDLSIM") {
        // ignore

      } else {
        // Unknown, warning
        PRINT("Warning: unknown command!");
        PRINT("   '" + command + " " + txt + "'");
        errors += 1;

      } //commands

      line_number += 1;
    } while (true);

    // End of file
    oplOnerr = null;                 // ONERR OFF
    if (ret !== -36) {
      // error (panel still hidden - surface via info box, not gPRINT)
      gAT(0, 0);
      gPRINT("ERROR " + GEN$(ret, 10));
      PRINT("ERROR " + GEN$(ret, 10));
      gIPRINT("Panel read error - press any key", 3);
      await GET();
      gIPRINT("");
      STOP();
    }
    ret = IOCLOSE(fileHandle);

    if (errors !== 0) {
      PRINT("There were errors");
      PRINT("Press a key to continue...");
      gIPRINT("There were errors - press any key", 3);
      await GET();
      gIPRINT("");
    }

    return;
  } catch (e) {
    if (!onerrCatch(e)) throw e;
  }

  // parseerr::
  oplOnerr = null;                   // ONERR OFF
  PRINT(CHR$(7));
  PRINT("Parse error!");
  PRINT(txt);
  PRINT(ERR$(oplErr));
  PRINT(ERRX$());
  gIPRINT("Parse error - press any key", 3);
  await GET();
  gIPRINT("");
  STOP();
}

async function parsepanel_v01(file) {
  let fileHandle, ret, txt = "", arg = "";
  let name = "", up = "", dn = "", len, lim;
  let x, y, sprite;
  let base = "", nor = "", alt = "", basedir = "", direction, speed;
  let block, type, berthx, berthy, berthalign;
  let locname = "", platfname = "", subname, subdir;
  let style;
  let line;
  let lastcircuit = null;
  let linetxt;
  let offsetX = 0, offsetY = 0;

  line = 1;
  globalThis.__pcLine = line;         // tooling hook: tools/panelcheck.js
  ret = IOOPEN(v => { fileHandle = v; }, file + ".pnl", 0x0000 | 0x0020 | 0x0400);

  offsetX = 0;
  offsetY = 0;

  gUSE(panel_window);

  oplOnerr = () => {};               // ONERR parseerr::
  try {
    do {
      globalThis.__pcLine = line;     // (same hook; keeps report in sync)
      ret = IOREAD(fileHandle, v => { txt = v; }, 255);
      if (ret < 0) {
        break;
      }

      linetxt = txt;

      // Trim line
      while (LEFT$(txt, 1) === " " || LEFT$(txt, 1) === "\t") {
        txt = RIGHT$(txt, LEN(txt) - 1);
      }

      // Parse line
      if (LEN(txt) === 0) {
        // lege string
      } else if (LEFT$(txt, 1) === "!") {
        gUPDATE();
      } else if (LEFT$(txt, 5) === "SIZE ") {
        // Nieuwe bmp met gegeven maten - source quirk: strips 8, not 5
        txt = RIGHT$(txt, LEN(txt) - 8);
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg);
        gSETWIN(0, 0, x * TILE_WIDTH, y * TILE_HEIGHT);
      } else if (UPPER$(LEFT$(txt, 8)) === "CIRCUIT ") {
        // Circuit
        txt = RIGHT$(txt, LEN(txt) - 8);
        ({arg, txt} = getnextargument(txt));
        name = arg;
        ({arg, txt} = getnextargument(txt));
        up = arg;
        ({arg, txt} = getnextargument(txt));
        dn = arg;
        ({arg, txt} = getnextargument(txt));
        len = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        lim = VAL(arg);
        lastcircuit = createcircuit(name, up, dn, len, lim);
      } else if (UPPER$(LEFT$(txt, 9)) === "DIRCHANGE") {
        // Circuit verandert richting van trein
        lastcircuit.dirchange = 1;
      } else if (UPPER$(LEFT$(txt, 8)) === "ELEMENT ") {
        // Element
        txt = RIGHT$(txt, LEN(txt) - 8);
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        sprite = VAL(arg);
        addelementtocircuit(lastcircuit, x, y, sprite);
      } else if (UPPER$(LEFT$(txt, 9)) === "PLATFORM ") {
        // Platform
        txt = RIGHT$(txt, LEN(txt) - 8);
        ({arg, txt} = getnextargument(txt));
        locname = arg;
        ({arg, txt} = getnextargument(txt));
        platfname = arg;
        ({arg, txt} = getnextargument(txt));
        subname = arg;
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "D" || UPPER$(arg) === "DN" || UPPER$(arg) === "DOWN") {
          subdir = DIR_DN;
        } else if (UPPER$(arg) === "U" || UPPER$(arg) === "UP") {
          subdir = DIR_UP;
        } else if (UPPER$(arg) === "B" || UPPER$(arg) === "BOTH") {
          subdir = DIR_BOTH;
        } else {
          subdir = DIR_NONE;
        }
        createplatform(locname, platfname, subname, subdir, lastcircuit);
      } else if (UPPER$(LEFT$(txt, 9)) === "JUNCTION ") {
        // Junction
        txt = RIGHT$(txt, LEN(txt) - 9);
        ({arg, txt} = getnextargument(txt));
        name = arg;
        ({arg, txt} = getnextargument(txt));
        base = arg;
        ({arg, txt} = getnextargument(txt));
        nor = arg;
        ({arg, txt} = getnextargument(txt));
        alt = arg;
        ({arg, txt} = getnextargument(txt));
        basedir = arg;
        ({arg, txt} = getnextargument(txt));
        len = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        lim = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        speed = VAL(arg);
        if (speed === 0) {
          speed = 100;
        } else {
          speed = (1.0 / speed) * (0.9 + 0.2 * RND());
        }
        ({arg, txt} = getnextargument(txt));
        direction = arg;
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        sprite = VAL(arg);
        if (UPPER$(basedir) === "D" || UPPER$(basedir) === "DN" || UPPER$(basedir) === "DOWN") {
          basedir = GEN$(DIR_DN, 10);
        } else if (UPPER$(basedir) === "U" || UPPER$(basedir) === "UP") {
          basedir = GEN$(DIR_UP, 10);
        }
        if (UPPER$(direction) === "N" || UPPER$(direction) === "NOR" || UPPER$(direction) === "NORMAL") {
          direction = GEN$(JN_DIR_NOR, 10);
        } else if (UPPER$(direction) === "A" || UPPER$(direction) === "ALT") {
          direction = GEN$(JN_DIR_ALT, 10);
        }
        createjunction(name, base, nor, alt, VAL(basedir), len, lim, VAL(direction), speed, x, y, sprite, "");
      } else if (UPPER$(LEFT$(txt, 7)) === "SIGNAL ") {
        // Signal
        txt = RIGHT$(txt, LEN(txt) - 7);
        ({arg, txt} = getnextargument(txt));
        name = arg;
        ({arg, txt} = getnextargument(txt));
        basedir = arg;
        if (UPPER$(basedir) === "D" || UPPER$(basedir) === "DN" || UPPER$(basedir) === "DOWN") {
          basedir = GEN$(DIR_DN, 10);
        } else if (UPPER$(basedir) === "U" || UPPER$(basedir) === "UP") {
          basedir = GEN$(DIR_UP, 10);
        }
        ({arg, txt} = getnextargument(txt));
        block = arg;
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "MAN" || UPPER$(arg) === "M") {
          type = SIG_TYPE_MAN;
        } else {
          type = SIG_TYPE_AUTO;
        }
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        sprite = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        berthx = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        berthy = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "L" || UPPER$(arg) === "LEFT") {
          berthalign = TEXT_ALIGN_LEFT;
        } else if (UPPER$(arg) === "R" || UPPER$(arg) === "RIGHT") {
          berthalign = TEXT_ALIGN_RIGHT;
        } else {
          berthalign = TEXT_ALIGN_CENTER;
        }
        createsignal(name, VAL(basedir), block, type, x, y, sprite, berthx, berthy, berthalign);
      } else if (UPPER$(LEFT$(txt, 7)) === "BUFFER ") {
        // dir, block, berthx berthy berthalign
        txt = RIGHT$(txt, LEN(txt) - 7);
        ({arg, txt} = getnextargument(txt));
        name = arg;
        ({arg, txt} = getnextargument(txt));
        basedir = arg;
        if (UPPER$(basedir) === "D" || UPPER$(basedir) === "DN" || UPPER$(basedir) === "DOWN") {
          basedir = GEN$(DIR_DN, 10);
        } else if (UPPER$(basedir) === "U" || UPPER$(basedir) === "UP") {
          basedir = GEN$(DIR_UP, 10);
        }
        ({arg, txt} = getnextargument(txt));
        block = arg;
        ({arg, txt} = getnextargument(txt));
        berthx = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        berthy = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "L" || UPPER$(arg) === "LEFT") {
          berthalign = TEXT_ALIGN_LEFT;
        } else if (UPPER$(arg) === "R" || UPPER$(arg) === "RIGHT") {
          berthalign = TEXT_ALIGN_RIGHT;
        } else {
          berthalign = TEXT_ALIGN_CENTER;
        }
        createsignal(name, VAL(basedir), block, SIG_TYPE_BUFFER, -1, -1, 0, berthx, berthy, berthalign);
      } else if (UPPER$(LEFT$(txt, 7)) === "PORTAL ") {
        // dir, block, berthx berthy berthalign
        txt = RIGHT$(txt, LEN(txt) - 7);
        ({arg, txt} = getnextargument(txt));
        name = arg;
        ({arg, txt} = getnextargument(txt));
        basedir = arg;
        if (UPPER$(basedir) === "D" || UPPER$(basedir) === "DN" || UPPER$(basedir) === "DOWN") {
          basedir = GEN$(DIR_DN, 10);
        } else if (UPPER$(basedir) === "U" || UPPER$(basedir) === "UP") {
          basedir = GEN$(DIR_UP, 10);
        }
        ({arg, txt} = getnextargument(txt));
        block = arg;
        ({arg, txt} = getnextargument(txt));
        berthx = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        berthy = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "L" || UPPER$(arg) === "LEFT") {
          berthalign = TEXT_ALIGN_LEFT;
        } else if (UPPER$(arg) === "R" || UPPER$(arg) === "RIGHT") {
          berthalign = TEXT_ALIGN_RIGHT;
        } else {
          berthalign = TEXT_ALIGN_CENTER;
        }
        createsignal(name, VAL(basedir), block, SIG_TYPE_PORTAL, -1, -1, 0, berthx, berthy, berthalign);
      } else if (UPPER$(LEFT$(txt, 12)) === "UNPROTECTED ") {
        // dir, block, berthx berthy berthalign
        txt = RIGHT$(txt, LEN(txt) - 12);
        ({arg, txt} = getnextargument(txt));
        name = arg;
        ({arg, txt} = getnextargument(txt));
        basedir = arg;
        if (UPPER$(basedir) === "D" || UPPER$(basedir) === "DN" || UPPER$(basedir) === "DOWN") {
          basedir = GEN$(DIR_DN, 10);
        } else if (UPPER$(basedir) === "U" || UPPER$(basedir) === "UP") {
          basedir = GEN$(DIR_UP, 10);
        }
        ({arg, txt} = getnextargument(txt));
        block = arg;
        ({arg, txt} = getnextargument(txt));
        berthx = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        berthy = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "L" || UPPER$(arg) === "LEFT") {
          berthalign = TEXT_ALIGN_LEFT;
        } else if (UPPER$(arg) === "R" || UPPER$(arg) === "RIGHT") {
          berthalign = TEXT_ALIGN_RIGHT;
        } else {
          berthalign = TEXT_ALIGN_CENTER;
        }
        createsignal(name, VAL(basedir), block, SIG_TYPE_UNPROTECTED, -1, -1, 0, berthx, berthy, berthalign);
      } else if (UPPER$(LEFT$(txt, 7)) === "SYMBOL ") {
        // Symbol
        txt = RIGHT$(txt, LEN(txt) - 7);
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        sprite = VAL(arg);
        drawsymbol(x, y, sprite);
      } else if (LEFT$(txt, 1) === ";") {
        // Hidden comment
      } else if (LEFT$(txt, 5) === "TEXT ") {
        txt = RIGHT$(txt, LEN(txt) - 5);
        ({arg, txt} = getnextargument(txt));
        name = arg;
        ({arg, txt} = getnextargument(txt));
        x = VAL(arg) + offsetX;
        ({arg, txt} = getnextargument(txt));
        y = VAL(arg) + offsetY;
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "L" || UPPER$(arg) === "LEFT") {
          berthalign = TEXT_ALIGN_LEFT;
        } else if (UPPER$(arg) === "R" || UPPER$(arg) === "RIGHT") {
          berthalign = TEXT_ALIGN_RIGHT;
        } else {
          berthalign = TEXT_ALIGN_CENTER;
        }
        ({arg, txt} = getnextargument(txt));
        if (UPPER$(arg) === "I" || UPPER$(arg) === "INV" || UPPER$(arg) === "INVERTED") {
          style = TEXT_STYLE_INVERTED;
        } else {
          style = TEXT_STYLE_NORMAL;
        }
        drawtext4x8(name, x, y, berthalign, style);
      } else if (LEFT$(txt, 1) === "#") {
        PRINT(CHR$(7));
      } else if (LEFT$(txt, 7) === "OFFSET ") {
        txt = RIGHT$(txt, LEN(txt) - 7);
        ({arg, txt} = getnextargument(txt));
        offsetX = VAL(arg);
        ({arg, txt} = getnextargument(txt));
        offsetY = VAL(arg);
      } else {
        // unknown - source ignores (PRINT commented out)
      }

      line += 1;
    } while (true);
    oplOnerr = null;                 // ONERR OFF
    if (ret !== -36) {
      // error
      PRINT("ERROR " + GEN$(ret, 10));
    }
    ret = IOCLOSE(fileHandle);
    return;
  } catch (e) {
    if (!onerrCatch(e)) throw e;
  }

  // parseerr::
  PRINT(CHR$(7));
  PRINT("Parse error!");
  PRINT("line$=" + linetxt);
  gIPRINT("Parse error - press any key", 3);
  await GET();
  gIPRINT("");
  STOP();
}

async function initialisepanel() {
  let fileHandle, ret;
  let txt = "";

  printmessage("~Initializing panel...");
  // Open init.ttb
  ret = IOOPEN(v => { fileHandle = v; }, ttDir + "\\init.ttb", 0x0000 | 0x0020 | 0x0400);
  if (ret < 0) {
    PRINT("Can't open init.ttb!");
    return;
  }
  // Perform the commands in init.ttb
  while (true) {
    // Read the next line
    ret = IOREAD(fileHandle, v => { txt = v; }, 255);
    if (ret < 0) {
      break;
    }
    // Perform the command
    await processmessage(txt);
  }
  // Source leaks fileHandle here (latent bug, kept)
}
