// Regenerates every branded image from branding/logo.png:
//   public/icon.png           512×512 app icon (Windows, macOS)
//   public/sized/N×N.png      Linux icon set
//   public/favicon.png        the window / dev favicon
//   public/installer-sidebar.bmp  NSIS installer sidebar (164×314, 24-bit)
// The logo is one colour on transparency; it's tinted in the default accent
// on the default dark background (both from branding/brand-colors.json).
//
// Run: npm run brand   (uses the Electron already installed; no new deps)
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "branding", "logo.png");
const COLORS = JSON.parse(
  fs.readFileSync(path.join(ROOT, "branding", "brand-colors.json"), "utf8"),
);
const SIZES = [16, 32, 48, 64, 128, 256, 512];

/** 24-bit bottom-up BMP from RGBA pixels (alpha composited on `bg`). */
function bmp24(width, height, rgba) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + row * height;
  const b = Buffer.alloc(size);
  b.write("BM", 0);
  b.writeUInt32LE(size, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(width, 18);
  b.writeInt32LE(height, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(24, 28);
  b.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4;
    for (let x = 0; x < width; x++) {
      const i = src + x * 4;
      const o = 54 + y * row + x * 3;
      b[o] = rgba[i + 2];
      b[o + 1] = rgba[i + 1];
      b[o + 2] = rgba[i];
    }
  }
  return b;
}

// Runs in the hidden window: draw and return PNG data URLs / raw pixels.
const RENDER = (logo, colors, sizes) => `(async () => {
  const img = new Image();
  img.src = ${JSON.stringify(logo)};
  await img.decode();
  const tinted = (w, h) => {
    const c = new OffscreenCanvas(w, h), x = c.getContext("2d");
    x.drawImage(img, 0, 0, w, h);
    x.globalCompositeOperation = "source-in";
    x.fillStyle = ${JSON.stringify(colors.accent)};
    x.fillRect(0, 0, w, h);
    return c;
  };
  const toURL = async (c) => {
    const blob = await c.convertToBlob({ type: "image/png" });
    return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  };
  // App icon: rounded dark tile, logo inset.
  const icon = async (s) => {
    const c = new OffscreenCanvas(s, s), x = c.getContext("2d");
    const r = s * 0.22;
    x.fillStyle = ${JSON.stringify(colors.background)};
    x.beginPath(); x.roundRect(0, 0, s, s, r); x.fill();
    const pad = s * 0.14, inner = s - pad * 2;
    x.drawImage(tinted(Math.round(inner), Math.round(inner)), pad, pad, inner, inner);
    return toURL(c);
  };
  const out = { icons: {} };
  for (const s of ${JSON.stringify(sizes)}) out.icons[s] = await icon(s);
  out.favicon = await toURL(tinted(128, 128));
  // Installer sidebar: logo near the top on the dark background.
  const W = 164, H = 314;
  const c = new OffscreenCanvas(W, H), x = c.getContext("2d");
  x.fillStyle = ${JSON.stringify(colors.background)};
  x.fillRect(0, 0, W, H);
  x.drawImage(tinted(124, 124), 20, 40, 124, 124);
  x.fillStyle = ${JSON.stringify(colors.accent)};
  x.font = "bold 22px sans-serif"; x.textAlign = "center";
  x.fillText(${JSON.stringify(colors.name)}, W / 2, 200);
  out.sidebar = { w: W, h: H, px: Array.from(x.getImageData(0, 0, W, H).data) };
  return out;
})()`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL("about:blank");
  const logo = `data:image/png;base64,${fs.readFileSync(SRC).toString("base64")}`;
  const out = await win.webContents.executeJavaScript(
    RENDER(logo, COLORS, SIZES),
  );
  const png = (u) => Buffer.from(u.split(",")[1], "base64");
  const pub = path.join(ROOT, "public");
  fs.mkdirSync(path.join(pub, "sized"), { recursive: true });
  for (const s of SIZES)
    fs.writeFileSync(
      path.join(pub, "sized", `${s}x${s}.png`),
      png(out.icons[s]),
    );
  fs.writeFileSync(path.join(pub, "icon.png"), png(out.icons[512]));
  fs.writeFileSync(path.join(pub, "favicon.png"), png(out.favicon));
  const { w, h, px } = out.sidebar;
  fs.writeFileSync(path.join(pub, "installer-sidebar.bmp"), bmp24(w, h, px));
  console.log("brand assets written from branding/logo.png");
  app.quit();
});
