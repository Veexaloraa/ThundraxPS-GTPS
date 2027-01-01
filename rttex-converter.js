/* FuriesPS RTTEX Converter
 * RTTEX/PNG conversion adapted from the GrowTools format workflow.
 * All conversion runs locally in the browser; files are never uploaded.
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const MAX_DIMENSION = 8192;
  const MAX_PIXELS = 64 * 1024 * 1024;
  let currentBlob = null;
  let currentFilename = "";
  let currentObjectUrl = "";
  let rttexDownloadUrl = "";

  function notify(message) {
    const toast = $("toastCopy");
    if (!toast) return window.alert(message);
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toast._rttexTimer);
    toast._rttexTimer = setTimeout(() => toast.classList.remove("show"), 3200);
  }
  function readU32(view, offset) {
    if (offset + 4 > view.byteLength) throw new Error("Header RTTEX terpotong.");
    return view.getUint32(offset, true);
  }
  function writeU32(view, offset, value) {
    view.setUint32(offset, value >>> 0, true);
  }
  function bytesToText(bytes, start, length) {
    return String.fromCharCode(...bytes.subarray(start, start + length));
  }
  function hashBytes(bytes) {
    let hash = 0x55555555;
    for (let i = 0; i < bytes.length; i++) {
      hash = ((hash >>> 27) + (hash << 5) + bytes[i]) | 0;
    }
    return (hash >>> 0).toString(16).toUpperCase().padStart(8, "0");
  }
  function ensurePako() {
    if (!window.pako || typeof window.pako.inflate !== "function" ||
        typeof window.pako.deflate !== "function") {
      throw new Error("Library kompresi belum termuat. Muat ulang halaman.");
    }
  }
  function unwrapRTTEX(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const magic = bytesToText(bytes, 0, Math.min(6, bytes.length));
    if (magic === "RTPACK") {
      if (bytes.length < 32) throw new Error("Header RTPACK tidak lengkap.");
      ensurePako();
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const compressedSize = readU32(view, 8);
      const rawSize = readU32(view, 12);
      const payload = bytes.subarray(32);
      if (compressedSize && compressedSize > payload.length) {
        throw new Error("Ukuran data kompresi RTPACK tidak cocok.");
      }
      const raw = window.pako.inflate(payload);
      if (rawSize && raw.length !== rawSize) {
        throw new Error("Ukuran hasil dekompresi tidak cocok dengan header RTPACK.");
      }
      return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    }
    if (magic !== "RTTXTR") throw new Error("Format tidak dikenali. File harus RTTXTR atau RTPACK.");
    return bytes;
  }
  function parseRTTEX(input) {
    const bytes = unwrapRTTEX(input);
    if (bytes.length < 124 || bytesToText(bytes, 0, 6) !== "RTTXTR") {
      throw new Error("Header RTTEX tidak valid atau terlalu pendek.");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const height = readU32(view, 8);
    const width = readU32(view, 12);
    const channels = bytes[28] === 1 ? 4 : 3;
    const pixelCount = width * height;
    const pixelOffset = 124;
    const requiredBytes = pixelCount * channels;
    if (!width || !height || width > MAX_DIMENSION || height > MAX_DIMENSION ||
        !Number.isSafeInteger(pixelCount) || pixelCount > MAX_PIXELS) {
      throw new Error("Dimensi texture tidak valid atau melewati batas aman.");
    }
    if (pixelOffset + requiredBytes > bytes.length) {
      throw new Error("Data pixel tidak lengkap. File rusak atau memakai varian format lain.");
    }
    const rgba = new Uint8ClampedArray(pixelCount * 4);
    if (channels === 4) {
      rgba.set(bytes.subarray(pixelOffset, pixelOffset + requiredBytes));
    } else {
      let src = pixelOffset;
      let dst = 0;
      for (let i = 0; i < pixelCount; i++) {
        rgba[dst++] = bytes[src++];
        rgba[dst++] = bytes[src++];
        rgba[dst++] = bytes[src++];
        rgba[dst++] = 255;
      }
    }
    return { width, height, rgba };
  }
  function makeCanvas(width, height, rgba, flipY) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Browser tidak mendukung Canvas 2D.");
    let pixels = rgba;
    if (flipY) {
      pixels = new Uint8ClampedArray(rgba.length);
      const rowBytes = width * 4;
      for (let y = 0; y < height; y++) {
        const sourceStart = y * rowBytes;
        const targetStart = (height - 1 - y) * rowBytes;
        pixels.set(rgba.subarray(sourceStart, sourceStart + rowBytes), targetStart);
      }
    }
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
    return canvas;
  }
  function canvasToBlob(canvas, type) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Gagal membuat file gambar.")), type || "image/png");
    });
  }
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  function showPreview(data) {
    currentBlob = data.blob;
    currentFilename = data.filename;
    if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = URL.createObjectURL(data.blob);
    const container = $("rttexPreviewContainer");
    const img = $("previewImg");
    const placeholder = $("previewPlaceholder");
    if (img) {
      img.src = currentObjectUrl;
      img.style.display = "block";
    }
    if (placeholder) placeholder.style.display = "none";
    if (container) container.classList.add("active");
    if ($("previewFileName")) $("previewFileName").textContent = data.filename;
    if ($("previewDimensions")) $("previewDimensions").textContent = data.width + " × " + data.height;
    if ($("previewHash")) $("previewHash").textContent = data.hash || "-";
    if ($("previewRTTEXHash")) $("previewRTTEXHash").textContent = data.rttexHash || "-";
    if ($("previewHashContainer")) $("previewHashContainer").style.display = data.rttexHash ? "block" : "none";
    if ($("previewDownloadBtn")) $("previewDownloadBtn").style.display = "inline-flex";
  }
  async function convertRTTEX(file) {
    const input = new Uint8Array(await file.arrayBuffer());
    const parsed = parseRTTEX(input);
    const canvas = makeCanvas(parsed.width, parsed.height, parsed.rgba, true);
    const blob = await canvasToBlob(canvas, "image/png");
    const outputName = file.name.replace(/\.(rttex|rttex2|bin)$/i, "") + ".png";
    if (rttexDownloadUrl) URL.revokeObjectURL(rttexDownloadUrl);
    rttexDownloadUrl = "";
    if ($("previewDownloadBtn")) {
      $("previewDownloadBtn").dataset.kind = "png";
      $("previewDownloadBtn").dataset.filename = outputName;
    }
    showPreview({ blob, filename: outputName, width: parsed.width, height: parsed.height, hash: hashBytes(input) });
    
    notify("Berhasil: " + parsed.width + " × " + parsed.height + " → PNG");
  }
  async function convertPNG(file) {
    if (file.type && !file.type.startsWith("image/")) {
      throw new Error("File bukan gambar. Gunakan PNG, JPG, atau WebP.");
    }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.decoding = "async";
      image.src = url;
      await image.decode();
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      const pixelCount = width * height;
      if (!width || !height || width > MAX_DIMENSION || height > MAX_DIMENSION ||
          !Number.isSafeInteger(pixelCount) || pixelCount > MAX_PIXELS) {
        throw new Error("Ukuran gambar melewati batas " + MAX_DIMENSION + " × " + MAX_DIMENSION + ".");
      }
      const previewCanvas = document.createElement("canvas");
      previewCanvas.width = width;
      previewCanvas.height = height;
      const previewCtx = previewCanvas.getContext("2d");
      if (!previewCtx) throw new Error("Browser tidak mendukung Canvas 2D.");
      previewCtx.drawImage(image, 0, 0, width, height);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Browser tidak mendukung Canvas 2D.");
      ctx.save();
      ctx.translate(0, height);
      ctx.scale(1, -1);
      ctx.drawImage(image, 0, 0, width, height);
      ctx.restore();
      const pixels = ctx.getImageData(0, 0, width, height).data;
      const raw = new Uint8Array(124 + pixels.length);
      raw.set([0x52, 0x54, 0x54, 0x58, 0x54, 0x52], 0);
      const view = new DataView(raw.buffer);
      writeU32(view, 8, height);
      writeU32(view, 12, width);
      writeU32(view, 16, 5121);
      writeU32(view, 20, height);
      writeU32(view, 24, width);
      raw[28] = 1;
      raw[29] = 0;
      writeU32(view, 32, 1);
      writeU32(view, 100, height);
      writeU32(view, 104, width);
      writeU32(view, 108, pixels.length);
      writeU32(view, 112, 0);
      writeU32(view, 116, 0);
      writeU32(view, 120, 0);
      raw.set(pixels, 124);
      ensurePako();
      const compressed = window.pako.deflate(raw);
      const packed = new Uint8Array(32 + compressed.length);
      packed.set([0x52, 0x54, 0x50, 0x41, 0x43, 0x4B], 0);
      const packedView = new DataView(packed.buffer);
      writeU32(packedView, 8, compressed.length);
      writeU32(packedView, 12, raw.length);
      packed[16] = 1;
      packed.set(compressed, 32);
      const outputName = file.name.replace(/\.(png|jpe?g|webp|bmp)$/i, "") + ".rttex";
      const textureBlob = new Blob([packed], { type: "application/octet-stream" });
      const previewBlob = await canvasToBlob(previewCanvas, "image/png");
      if (rttexDownloadUrl) URL.revokeObjectURL(rttexDownloadUrl);
      rttexDownloadUrl = URL.createObjectURL(textureBlob);
      showPreview({
        blob: previewBlob,
        filename: file.name,
        width,
        height,
        hash: hashBytes(packed),
        rttexHash: hashBytes(packed)
      });
      if ($("previewDownloadBtn")) {
        $("previewDownloadBtn").dataset.kind = "rttex";
        $("previewDownloadBtn").dataset.filename = outputName;
      }
      downloadBlob(textureBlob, outputName);
      notify("Berhasil: " + width + " × " + height + " → RTTEX");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  function chooseFile(accept, handler) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      if (file) {
        try {
          await handler(file);
        } catch (error) {
          console.error("[FuriesPS RTTEX]", error);
          notify(error && error.message ? error.message : "Konversi gagal.");
        }
      }
      input.remove();
    }, { once: true });
    document.body.appendChild(input);
    input.click();
  }
  function closePreview() {
    if ($("rttexPreviewContainer")) $("rttexPreviewContainer").classList.remove("active");
    if ($("previewImg")) {
      $("previewImg").removeAttribute("src");
      $("previewImg").style.display = "none";
    }
    if ($("previewPlaceholder")) $("previewPlaceholder").style.display = "block";
    if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
    if (rttexDownloadUrl) URL.revokeObjectURL(rttexDownloadUrl);
    currentObjectUrl = "";
    rttexDownloadUrl = "";
    currentBlob = null;
    currentFilename = "";
  }
  function bindDropTarget() {
    const targets = [$("rttexDropZone"), $("previewImageWrap")].filter(Boolean);
    targets.forEach((target) => {
      target.addEventListener("dragover", (event) => {
        event.preventDefault();
        target.classList.add("drag-over");
      });
      target.addEventListener("dragleave", () => target.classList.remove("drag-over"));
      target.addEventListener("drop", async (event) => {
        event.preventDefault();
        target.classList.remove("drag-over");
        const file = event.dataTransfer && event.dataTransfer.files[0];
        if (!file) return;
        try {
          const head = new Uint8Array(await file.slice(0, 6).arrayBuffer());
          if (/\.rttex(?:2)?$/i.test(file.name) || bytesToText(head, 0, 6) === "RTPACK" ||
              bytesToText(head, 0, 6) === "RTTXTR") {
            await convertRTTEX(file);
          } else {
            await convertPNG(file);
          }
        } catch (error) {
          console.error("[FuriesPS RTTEX]", error);
          notify(error && error.message ? error.message : "Konversi gagal.");
        }
      });
    });
  }
  document.addEventListener("DOMContentLoaded", () => {
    $("rttex_to_png")?.addEventListener("click", () =>
      chooseFile(".rttex,.rttex2,.bin,application/octet-stream", convertRTTEX));
    $("png_to_rttex")?.addEventListener("click", () =>
      chooseFile("image/png,image/jpeg,image/webp,image/bmp", convertPNG));
    $("previewCloseBtn")?.addEventListener("click", closePreview);
    $("previewDownloadBtn")?.addEventListener("click", () => {
      const button = $("previewDownloadBtn");
      if (button && button.dataset.kind === "rttex" && rttexDownloadUrl) {
        const a = document.createElement("a");
        a.href = rttexDownloadUrl;
        a.download = button.dataset.filename || "texture.rttex";
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else if (currentBlob) {
        downloadBlob(currentBlob, currentFilename || "texture.png");
      }
    });
    bindDropTarget();
  });
})();