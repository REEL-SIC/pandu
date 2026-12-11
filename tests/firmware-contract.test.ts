import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");

function assertBalancedCppDelimiters(source: string, fileName: string) {
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;
  let braceDepth = 0;
  let parenDepth = 0;

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1] ?? "";

    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inSingleQuote) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === "'") inSingleQuote = false;
      continue;
    }
    if (inDoubleQuote) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === '"') inDoubleQuote = false;
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingleQuote = true;
      continue;
    }
    if (ch === '"') {
      inDoubleQuote = true;
      continue;
    }

    if (ch === "{") braceDepth++;
    else if (ch === "}") braceDepth--;
    else if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth--;

    assert.ok(
      braceDepth >= 0,
      `${fileName}: unmatched closing brace '}' near index ${i}`
    );
    assert.ok(
      parenDepth >= 0,
      `${fileName}: unmatched closing paren ')' near index ${i}`
    );
  }

  assert.equal(braceDepth, 0, `${fileName}: unbalanced '{}' (depth ${braceDepth})`);
  assert.equal(parenDepth, 0, `${fileName}: unbalanced '()' (depth ${parenDepth})`);
}

test("legacy sketch.ino files are removed and Pandu P-067 firmware files exist with balanced delimiters", () => {
  assert.equal(
    fs.existsSync(path.join(rootDir, "sketch.ino")),
    false,
    "root sketch.ino must be removed"
  );
  assert.equal(
    fs.existsSync(path.join(rootDir, "esp32", "sketch.ino")),
    false,
    "esp32/sketch.ino must be removed"
  );

  const requiredFiles = [
    path.join(rootDir, "esp32", "Pandu_DevKit_P067.ino"),
    path.join(rootDir, "esp32", "Pandu_Cam_Firebase_P067.ino"),
    path.join(rootDir, "esp32", "Pandu_EdgeAI_Model.h"),
  ];

  for (const filePath of requiredFiles) {
    assert.equal(fs.existsSync(filePath), true, `Missing ${filePath}`);
    const content = fs.readFileSync(filePath, "utf8");
    assertBalancedCppDelimiters(content, path.basename(filePath));
  }
});

test("Pandu_DevKit_P067.ino matches 650ms fast PTT and 1x/2x/3x button protocol", () => {
  const devkit = fs.readFileSync(
    path.join(rootDir, "esp32", "Pandu_DevKit_P067.ino"),
    "utf8"
  );
  assert.match(devkit, /BATAS_TAHAN_REKAM_MS\s*=\s*650\b/);
  assert.match(devkit, /Serial2\.println\("VOICE"\)/);
  assert.ok(devkit.includes("SCAN_2X_FOTO"));
  assert.ok(devkit.includes("SOS_PAKSA_3X_KLIK"));
  assert.ok(devkit.includes("BATALKAN_ALARM"));
  assert.ok(devkit.includes("STATUS_1X"));
});

test("Pandu_Cam_Firebase_P067.ino points to pandu-server RTDB and sends atomic scan + fast VOICE", () => {
  const cam = fs.readFileSync(
    path.join(rootDir, "esp32", "Pandu_Cam_Firebase_P067.ino"),
    "utf8"
  );
  assert.ok(
    cam.includes("https://pandu-server-default-rtdb.asia-southeast1.firebasedatabase.app"),
    "CAM must point to pandu-server-default-rtdb Firebase host"
  );
  assert.equal(
    cam.includes("reel-teman-jalan-default-rtdb"),
    false,
    "Old reel-teman-jalan host must not appear in active CAM firmware"
  );
  assert.ok(cam.includes("aksi_seq"));
  assert.ok(cam.includes("uptime_ms"));
  assert.ok(cam.includes("SCAN_2X_FOTO"));
  assert.ok(cam.includes("SCAN_KAMERA_NO_FOTO"));
  assert.ok(cam.includes("HOLD_VOICE_AI"));
  assert.ok(cam.includes("AI_AMAN_95"));
});
