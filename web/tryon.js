import { listJoin, productName, productText, shapeAdvice, t, term } from "./locale.js?v=rigid2";

const MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.17/wasm";
const VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.17";

const LM = {
  forehead: 10,
  chin: 152,
  cheekL: 234,
  cheekR: 454,
  templeL: 54,
  templeR: 284,
  jawL: 172,
  jawR: 397,
  jawCL: 132,
  jawCR: 361,
  eyeR: 33,
  eyeL: 263,
  nose: 1,
  bridge: 168,
};

const GUIDES = {
  round: {
    label: "دائري",
    advice: "وجهك متقارب الطول والعرض. الإطارات الزاوية والمربعة والكات آي تضيف تحديداً أوضح.",
  },
  square: {
    label: "مربع",
    advice: "زوايا الفك واضحة. الإطارات الدائرية والأفياتور تنعّم الملامح وتوازن الوجه.",
  },
  oval: {
    label: "بيضاوي",
    advice: "نسب الوجه متوازنة. أغلب الإطارات تليق إذا كان عرضها قريباً من عرض الوجه.",
  },
  rectangle: {
    label: "مستطيل",
    advice: "الوجه أطول من عرضه. الإطارات العريضة والدائرية والأفياتور تكسر الطول.",
  },
  heart: {
    label: "قلب",
    advice: "الجبهة أعرض من الذقن. الإطارات الخفيفة والدائرية توازن الوجه دون ثقل من الأعلى.",
  },
};

let landmarkerPromise = null;

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function corner(a, b, c) {
  const ba = [a[0] - b[0], a[1] - b[1]];
  const bc = [c[0] - b[0], c[1] - b[1]];
  const denom = Math.hypot(ba[0], ba[1]) * Math.hypot(bc[0], bc[1]);
  if (denom < 1e-6) return 180;
  const cos = (ba[0] * bc[0] + ba[1] * bc[1]) / denom;
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

function classify(lengthRatio, templeRatio, jawRatio, jawAngle) {
  const taper = templeRatio - jawRatio;
  if (taper >= 0.12 && jawRatio < 0.8) return "heart";
  if (lengthRatio >= 1.4) return "rectangle";
  if (lengthRatio < 1.34 && jawRatio >= 0.86 && jawAngle <= 150) return "square";
  if (lengthRatio < 1.2 && jawRatio >= 0.8 && jawAngle >= 130) return "round";
  return "oval";
}

function point(landmarks, index, width, height) {
  const mark = landmarks[index];
  if (!mark) return null;
  return [mark.x * width, mark.y * height];
}

const FACE_FOV = (63 * Math.PI) / 180;
const CANON_FACE = 15.48619;
const CANON_EYE_Y = 2.624618;
const CANON_BRIDGE_Z = 5.236015;

function matrixOf(matrix) {
  if (!matrix) return null;
  if (matrix.data && matrix.data.length === 16) return matrix.data;
  if (matrix.length === 16 && typeof matrix[0] === "number") return matrix;
  if (matrix.length === 4 && matrix[0] && matrix[0].length === 4) {
    const flat = [];
    for (let col = 0; col < 4; col += 1) {
      for (let row = 0; row < 4; row += 1) flat.push(matrix[row][col]);
    }
    return flat;
  }
  return null;
}

function applyMatrix(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function projectPoint(point, width, height) {
  const z = point[2];
  if (!(z < -1)) return null;
  const focal = height / 2 / Math.tan(FACE_FOV / 2);
  return [width / 2 + (point[0] * focal) / -z, height / 2 - (point[1] * focal) / -z];
}

function projectCanonical(matrix, point, width, height) {
  return projectPoint(applyMatrix(matrix, point[0], point[1], point[2]), width, height);
}

function blendMatrix(prev, next, amount) {
  if (!prev) return Float32Array.from(next);
  const out = new Float32Array(16);
  for (let i = 0; i < 16; i += 1) out[i] = prev[i] + (next[i] - prev[i]) * amount;
  out[3] = 0;
  out[7] = 0;
  out[11] = 0;
  out[15] = 1;
  return out;
}

function squareToQuad(x0, y0, x1, y1, x2, y2, x3, y3) {
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;
  if (Math.abs(dx3) < 1e-8 && Math.abs(dy3) < 1e-8) {
    return [x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0, 0, 1];
  }
  const den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) < 1e-8) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

function mapQuad(H, u, v) {
  const w = H[6] * u + H[7] * v + H[8];
  if (Math.abs(w) < 1e-8) return null;
  return [(H[0] * u + H[1] * v + H[2]) / w, (H[3] * u + H[4] * v + H[5]) / w];
}

function affineTriangle(s0, s1, s2, d0, d1, d2) {
  const den = s0[0] * (s1[1] - s2[1]) + s1[0] * (s2[1] - s0[1]) + s2[0] * (s0[1] - s1[1]);
  if (Math.abs(den) < 1e-6) return null;
  const a = (d0[0] * (s1[1] - s2[1]) + d1[0] * (s2[1] - s0[1]) + d2[0] * (s0[1] - s1[1])) / den;
  const c = (d0[0] * (s2[0] - s1[0]) + d1[0] * (s0[0] - s2[0]) + d2[0] * (s1[0] - s0[0])) / den;
  const e = (d0[0] * (s1[0] * s2[1] - s2[0] * s1[1]) + d1[0] * (s2[0] * s0[1] - s0[0] * s2[1]) + d2[0] * (s0[0] * s1[1] - s1[0] * s0[1])) / den;
  const b = (d0[1] * (s1[1] - s2[1]) + d1[1] * (s2[1] - s0[1]) + d2[1] * (s0[1] - s1[1])) / den;
  const d = (d0[1] * (s2[0] - s1[0]) + d1[1] * (s0[0] - s2[0]) + d2[1] * (s1[0] - s0[0])) / den;
  const f = (d0[1] * (s1[0] * s2[1] - s2[0] * s1[1]) + d1[1] * (s2[0] * s0[1] - s0[0] * s2[1]) + d2[1] * (s0[0] * s1[1] - s1[0] * s0[1])) / den;
  return [a, b, c, d, e, f];
}

function drawPerspective(ctx, image, quad) {
  const H = squareToQuad(quad[0][0], quad[0][1], quad[1][0], quad[1][1], quad[2][0], quad[2][1], quad[3][0], quad[3][1]);
  if (!H) return;
  const cols = 18;
  const rows = 8;
  const base = ctx.getTransform();
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const u0 = col / cols;
      const v0 = row / rows;
      const u1 = (col + 1) / cols;
      const v1 = (row + 1) / rows;
      const d00 = mapQuad(H, u0, v0);
      const d10 = mapQuad(H, u1, v0);
      const d11 = mapQuad(H, u1, v1);
      const d01 = mapQuad(H, u0, v1);
      if (!d00 || !d10 || !d11 || !d01) continue;
      const s00 = [u0 * image.width, v0 * image.height];
      const s10 = [u1 * image.width, v0 * image.height];
      const s11 = [u1 * image.width, v1 * image.height];
      const s01 = [u0 * image.width, v1 * image.height];
      drawMappedTriangle(ctx, image, base, s00, s10, s11, d00, d10, d11);
      drawMappedTriangle(ctx, image, base, s00, s11, s01, d00, d11, d01);
    }
  }
  ctx.setTransform(base);
}

function drawMappedTriangle(ctx, image, base, s0, s1, s2, d0, d1, d2) {
  const affine = affineTriangle(s0, s1, s2, d0, d1, d2);
  if (!affine) return;
  ctx.setTransform(base);
  ctx.beginPath();
  ctx.moveTo(d0[0], d0[1]);
  ctx.lineTo(d1[0], d1[1]);
  ctx.lineTo(d2[0], d2[1]);
  ctx.closePath();
  ctx.save();
  ctx.clip();
  ctx.transform(affine[0], affine[1], affine[2], affine[3], affine[4], affine[5]);
  ctx.drawImage(image, 0, 0);
  ctx.restore();
}

function shapeFrom(landmarks, width, height) {
  if (!landmarks || landmarks.length <= LM.cheekR) return null;
  const xy = (index) => point(landmarks, index, width, height);
  const cheekL = xy(LM.cheekL);
  const cheekR = xy(LM.cheekR);
  if (!cheekL || !cheekR) return null;
  const cheek = dist(cheekL, cheekR);
  if (cheek < 8) return null;
  const lengthRatio = dist(xy(LM.forehead), xy(LM.chin)) / cheek;
  const templeRatio = dist(xy(LM.templeL), xy(LM.templeR)) / cheek;
  const jawRatio = dist(xy(LM.jawL), xy(LM.jawR)) / cheek;
  const jawAngle = (corner(cheekL, xy(LM.jawCL), xy(LM.jawL)) + corner(cheekR, xy(LM.jawCR), xy(LM.jawR))) / 2;
  return classify(lengthRatio, templeRatio, jawRatio, jawAngle);
}

async function createLandmarker() {
  const vision = await import(VISION);
  const fileset = await vision.FilesetResolver.forVisionTasks(WASM);
  const options = {
    numFaces: 1,
    runningMode: "VIDEO",
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: true,
  };
  try {
    return await vision.FaceLandmarker.createFromOptions(fileset, {
      ...options,
      baseOptions: { modelAssetPath: MODEL, delegate: "GPU" },
    });
  } catch {
    return vision.FaceLandmarker.createFromOptions(fileset, {
      ...options,
      baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
    });
  }
}

function landmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = createLandmarker().catch((error) => {
      landmarkerPromise = null;
      throw error;
    });
  }
  return landmarkerPromise;
}

const imageCache = new Map();

function loadImage(src) {
  if (imageCache.has(src)) return imageCache.get(src);
  const pending = new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("image"));
    image.src = src;
  });
  imageCache.set(src, pending);
  return pending;
}

export function mountTryOn(root, options) {
  const products = options.products.filter((item) => item.stock > 0);
  let currentId = options.initialId && products.some((item) => item.id === options.initialId)
    ? options.initialId
    : (products[0] ? products[0].id : "");
  let stream = null;
  let raf = 0;
  let stopped = false;
  let tracker = null;
  let facing = "user";
  let missed = 0;
  let pendingKey = "";
  let pendingCount = 0;
  let stableKey = "";
  let glasses = null;
  let lastTs = 0;
  let fit = null;
  let fitCount = 0;
  let fitFace = 0;
  let fitRatio = 0;
  let fitEyes = 0;
  let fitStarted = 0;
  let poseMatrix = null;
  const state = { scale: 100, dy: 0 };
  const temples = new Map();

  root.innerHTML = `
    <section class="wrap try-page">
      <p class="kicker">${esc(t("live"))}</p>
      <div class="try-layout">
        <div>
          <div class="stage" id="stage">
            <div class="stage-placeholder" id="stage-empty">
              <div>
                <h2>${esc(t("lookAt"))}</h2>
                <p>${esc(t("privacyCam"))}</p>
                <button type="button" class="btn light" id="start-cam">${esc(t("startCam"))}</button>
              </div>
            </div>
            <canvas id="stage-canvas" hidden></canvas>
            <p class="hint" id="turn-hint" hidden>${esc(t("fitFace"))}</p>
            <div class="stage-bar" id="stage-bar" hidden>
              <button type="button" id="shot">${esc(t("capture"))}</button>
              <button type="button" id="flip">${esc(t("flipCam"))}</button>
              <button type="button" id="stop-cam">${esc(t("stopCam"))}</button>
            </div>
          </div>
          <div class="film" id="film"></div>
        </div>
        <aside class="try-panel">
          <p class="kicker" id="try-brand"></p>
          <h1 id="try-name"></h1>
          <div class="price-row" id="try-price"></div>
          <p id="try-desc"></p>
          <label class="slider">${esc(t("frameSize"))}
            <input id="scale" type="range" min="80" max="150" value="100">
          </label>
          <label class="slider">${esc(t("frameHeight"))}
            <input id="dy" type="range" min="-80" max="80" value="0">
          </label>
          <label id="lens-wrap">${esc(t("lens"))}
            <select id="lens-pick"></select>
          </label>
          <button type="button" class="btn block" id="try-add">${esc(t("addCart"))}</button>
          <a class="btn ghost block" id="try-product" href="#/shop">${esc(t("framePage"))}</a>
          <div class="advice" id="advice">${esc(t("moveFace"))}</div>
          <div id="shot-box"></div>
        </aside>
      </div>
    </section>
  `;

  const stage = root.querySelector("#stage");
  const empty = root.querySelector("#stage-empty");
  const canvas = root.querySelector("#stage-canvas");
  const ctx = canvas.getContext("2d");
  const video = document.createElement("video");
  video.playsInline = true;
  video.muted = true;
  video.autoplay = true;
  video.setAttribute("playsinline", "");
  video.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;pointer-events:none";
  stage.appendChild(video);
  const film = root.querySelector("#film");
  const advice = root.querySelector("#advice");
  const turnHint = root.querySelector("#turn-hint");

  function current() {
    return products.find((item) => item.id === currentId) || products[0] || null;
  }

  function paintPanel() {
    const product = current();
    if (!product) return;
    const house = /^(نظارات مسلم|مسلم|moslem|muslam|muslem)$/i.test(String(product.brand || ""));
    root.querySelector("#try-brand").textContent = house ? "Muslim" : term(product.brand);
    root.querySelector("#try-name").textContent = productName(product.name);
    const discount = product.old_price > product.price;
    root.querySelector("#try-price").innerHTML = `${options.money(product.price)}${discount ? `<s>${options.money(product.old_price)}</s>` : ""}`;
    root.querySelector("#try-desc").textContent = productText(product.name, product.description);
    root.querySelector("#try-product").href = `#/product/${encodeURIComponent(product.id)}`;
    const lensWrap = root.querySelector("#lens-wrap");
    const select = root.querySelector("#lens-pick");
    const medical = product.kind === "طبية";
    lensWrap.hidden = !medical;
    if (medical) {
      select.innerHTML = options.lenses
        .filter((item) => item.id !== "none")
        .map((item) => `<option value="${esc(item.id)}">${esc(term(item.label))}${item.price ? ` · +${options.money(item.price)}` : ""}</option>`)
        .join("");
    }
    film.querySelectorAll("button").forEach((button) => {
      button.classList.toggle("is-on", button.dataset.id === product.id);
    });
    const wear = product.wear || String(product.image || "").replace(/\.png(?=$|\?)/, "_wear.png");
    loadImage(wear).then((image) => {
      if (current()?.id === product.id) glasses = image;
    }).catch(() => loadImage(product.image).then((image) => {
      if (current()?.id === product.id) glasses = image;
    })).catch(() => {
      glasses = null;
    });
  }

  film.innerHTML = products.map((product) => `
    <button type="button" data-id="${esc(product.id)}" class="${product.id === currentId ? "is-on" : ""}">
      <img src="${esc(product.image)}" alt="">
      <small>${esc(productName(product.name))}</small>
    </button>
  `).join("");
  film.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-id]");
    if (!button) return;
    const next = `#/tryon/${encodeURIComponent(button.dataset.id)}`;
    if (location.hash === next) select(button.dataset.id);
    else location.hash = next;
  });

  root.querySelector("#scale").addEventListener("input", (event) => {
    state.scale = Number(event.target.value);
  });
  root.querySelector("#dy").addEventListener("input", (event) => {
    state.dy = Number(event.target.value);
  });
  root.querySelector("#try-add").addEventListener("click", () => {
    const product = current();
    if (!product) return;
    const lens = product.kind === "طبية" ? root.querySelector("#lens-pick").value : "none";
    options.onAdd(product, lens);
  });
  root.querySelector("#start-cam").addEventListener("click", () => { start().catch(showCameraError); });
  root.querySelector("#stop-cam").addEventListener("click", stopCamera);
  root.querySelector("#flip").addEventListener("click", () => {
    facing = facing === "user" ? "environment" : "user";
    start().catch(showCameraError);
  });
  root.querySelector("#shot").addEventListener("click", capture);

  function showCameraError(error) {
    const name = error && error.name;
    let message = t("camFail");
    if (name === "NotAllowedError" || name === "SecurityError") {
      message = t("camDenied");
    } else if (name === "NotFoundError" || name === "OverconstrainedError") {
      message = t("camMissing");
    } else if (!navigator.mediaDevices) {
      message = t("camUnsupported");
    }
    empty.hidden = false;
    empty.innerHTML = `<div><h2>${esc(t("camUnavailable"))}</h2><p>${esc(message)}</p><button type="button" class="btn light" id="start-cam">${esc(t("retry"))}</button></div>`;
    empty.querySelector("#start-cam").addEventListener("click", () => { start().catch(showCameraError); });
    canvas.hidden = true;
    root.querySelector("#stage-bar").hidden = true;
  }

  function stopCamera() {
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    fit = null;
    fitCount = 0;
    fitFace = 0;
    fitRatio = 0;
    fitEyes = 0;
    fitStarted = 0;
    poseMatrix = null;
    canvas.hidden = true;
    root.querySelector("#stage-bar").hidden = true;
    turnHint.hidden = true;
    empty.hidden = false;
    empty.innerHTML = `<div><h2>${esc(t("lookAt"))}</h2><p>${esc(t("privacyCam"))}</p><button type="button" class="btn light" id="start-cam">${esc(t("startCam"))}</button></div>`;
    empty.querySelector("#start-cam").addEventListener("click", () => { start().catch(showCameraError); });
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw Object.assign(new Error("no camera"), { name: "SecurityError" });
    }
    if (stream) stream.getTracks().forEach((track) => track.stop());
    fit = null;
    fitCount = 0;
    fitFace = 0;
    fitRatio = 0;
    fitEyes = 0;
    fitStarted = 0;
    poseMatrix = null;
    empty.hidden = false;
    empty.innerHTML = `<div><h2>${esc(t("openingCam"))}</h2><p>${esc(t("openingCamBody"))}</p></div>`;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    if (stopped) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    video.srcObject = stream;
    await video.play();
    canvas.hidden = false;
    empty.hidden = true;
    root.querySelector("#stage-bar").hidden = false;
    turnHint.hidden = false;
    turnHint.textContent = t("fitFace");
    if (!tracker) {
      try {
        tracker = await landmarker();
      } catch {
        empty.hidden = false;
        canvas.hidden = true;
        empty.innerHTML = `<div><h2>${esc(t("trackFail"))}</h2><p>${esc(t("trackFailBody"))}</p><button type="button" class="btn light" id="start-cam">${esc(t("retry"))}</button></div>`;
        empty.querySelector("#start-cam").addEventListener("click", () => { start().catch(showCameraError); });
        return;
      }
    }
    if (stopped) return;
    cancelAnimationFrame(raf);
    const loop = () => {
      if (stopped) return;
      draw();
      raf = requestAnimationFrame(loop);
    };
    loop();
  }

  function draw() {
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const mirror = facing === "user";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    if (mirror) {
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, width, height);
    if (tracker && video.readyState >= 2) {
      try {
        let ts = performance.now();
        if (ts <= lastTs) ts = lastTs + 1;
        lastTs = ts;
        const result = tracker.detectForVideo(video, ts);
        const marks = result?.faceLandmarks?.[0];
        const matrix = matrixOf(result?.facialTransformationMatrixes?.[0]);
        if (marks) {
          missed = 0;
          if (matrix) poseMatrix = blendMatrix(poseMatrix, matrix, 0.48);
          const right = point(marks, LM.eyeR, width, height);
          const left = point(marks, LM.eyeL, width, height);
          if (right && left) {
            const eyeDist = dist(right, left);
            const nose = point(marks, LM.nose, width, height);
            const midX = (right[0] + left[0]) / 2;
            const midY = (right[1] + left[1]) / 2;
            const axisX = (left[0] - right[0]) / Math.max(eyeDist, 1);
            const axisY = (left[1] - right[1]) / Math.max(eyeDist, 1);
            const turned = nose ? Math.abs((nose[0] - midX) * axisX + (nose[1] - midY) * axisY) / Math.max(eyeDist, 1) > 0.16 : false;
            if (!fit) {
              const cheekA = point(marks, LM.cheekL, width, height);
              const cheekB = point(marks, LM.cheekR, width, height);
              turnHint.hidden = false;
              turnHint.textContent = t("fitFace");
              if (!fitStarted) fitStarted = performance.now();
              if (!turned && cheekA && cheekB) {
                const face = dist(cheekA, cheekB);
                let ratio = 1;
                if (poseMatrix) {
                  const sideA = projectCanonical(poseMatrix, [-7.743095, 2.364999, -2.005167], width, height);
                  const sideB = projectCanonical(poseMatrix, [7.743095, 2.364999, -2.005167], width, height);
                  const seen = sideA && sideB ? dist(sideA, sideB) : 0;
                  if (seen > 8) ratio = face / seen;
                }
                if (face > 8) {
                  fitFace += face;
                  fitEyes += eyeDist;
                  fitRatio += ratio;
                  fitCount += 1;
                  if (fitCount >= 36 && performance.now() - fitStarted > 1400) {
                    fit = { ratio: fitRatio / fitCount, face: fitFace / fitCount, eye: fitEyes / fitCount };
                  }
                }
              }
            } else {
              turnHint.hidden = true;
              if (poseMatrix) drawGlasses(poseMatrix, width, height);
              else drawFlatGlasses(marks, width, height);
            }
            const key = shapeFrom(marks, width, height);
            if (key) rememberShape(key);
          }
        } else {
          missed += 1;
          if (missed > 12) {
            poseMatrix = null;
            fit = null;
            fitCount = 0;
            fitFace = 0;
            fitRatio = 0;
            fitEyes = 0;
            fitStarted = 0;
            turnHint.hidden = false;
            turnHint.textContent = t("fitFace");
          }
        }
      } catch {
        turnHint.hidden = true;
      }
    }
    ctx.restore();
  }

  function eyeCenter(marks, outer, inner, width, height) {
    const a = point(marks, outer, width, height);
    const b = point(marks, inner, width, height);
    if (a && b) return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return a || b;
  }

  function drawFlatGlasses(marks, width, height) {
    if (!glasses || !fit) return;
    const eyeA = eyeCenter(marks, 33, 133, width, height);
    const eyeB = eyeCenter(marks, 263, 362, width, height);
    if (!eyeA || !eyeB) return;
    const eyeDist = dist(eyeA, eyeB);
    if (eyeDist < 12) return;
    const nose = point(marks, LM.nose, width, height);
    const midX = (eyeA[0] + eyeB[0]) / 2;
    const midY = (eyeA[1] + eyeB[1]) / 2;
    const axisX = (eyeB[0] - eyeA[0]) / eyeDist;
    const axisY = (eyeB[1] - eyeA[1]) / eyeDist;
    const yaw = nose ? Math.max(-0.7, Math.min(0.7, ((nose[0] - midX) * axisX + (nose[1] - midY) * axisY) / eyeDist)) : 0;
    const scale = fit.eye ? (eyeDist / Math.max(Math.cos(yaw), 0.55)) / fit.eye : 1;
    const drawW = (fit.face || eyeDist * 2.2) * scale * 0.94 * (state.scale / 100);
    const drawH = drawW * (glasses.height / Math.max(glasses.width, 1));
    const angle = Math.atan2(eyeB[1] - eyeA[1], eyeB[0] - eyeA[0]);
    const cx = midX;
    const cy = midY + drawH * 0.08 + state.dy * 0.45;
    const near = 1 + Math.abs(yaw) * 0.18;
    const far = 1 - Math.abs(yaw) * 0.28;
    const leftScale = yaw < 0 ? far : near;
    const rightScale = yaw < 0 ? near : far;
    const shift = yaw * drawW * 0.16;
    const corner = (lx, ly, sideScale) => {
      const x = lx * sideScale + shift;
      const y = ly * sideScale;
      return [
        cx + Math.cos(angle) * x - Math.sin(angle) * y,
        cy + Math.sin(angle) * x + Math.cos(angle) * y,
      ];
    };
    drawPerspective(ctx, glasses, [
      corner(-drawW / 2, -drawH * 0.48, leftScale),
      corner(drawW / 2, -drawH * 0.48, rightScale),
      corner(drawW / 2, drawH * 0.52, rightScale),
      corner(-drawW / 2, drawH * 0.52, leftScale),
    ]);
  }

  function drawGlasses(matrix, width, height) {
    if (!glasses || !fit || !matrix) return;
    const ratio = fit.ratio;
    const glassW = CANON_FACE * ratio * 0.94 * (state.scale / 100);
    const glassH = glassW * (glasses.height / Math.max(glasses.width, 1));
    const cy = CANON_EYE_Y - 0.42 - state.dy * 0.012;
    const cz = 3.45;
    const halfW = glassW / 2;
    const halfH = glassH / 2;
    const corners = [
      [-halfW, cy + halfH, cz],
      [halfW, cy + halfH, cz],
      [halfW, cy - halfH, cz],
      [-halfW, cy - halfH, cz],
    ].map((corner) => projectCanonical(matrix, corner, width, height));
    if (corners.some((corner) => !corner)) return;
    drawTemples(matrix, width, height, glassW, cy, cz, ratio);
    drawPerspective(ctx, glasses, corners);
  }

  function templeColor() {
    const key = glasses.src;
    if (temples.has(key)) return temples.get(key);
    const sample = document.createElement("canvas");
    sample.width = glasses.width;
    sample.height = glasses.height;
    const paint = sample.getContext("2d");
    paint.drawImage(glasses, 0, 0);
    const pixels = paint.getImageData(0, 0, sample.width, sample.height).data;
    let color = "rgb(24, 24, 24)";
    let darkest = 999;
    for (let i = 0; i < pixels.length; i += 16) {
      if (pixels[i + 3] < 180) continue;
      const lum = pixels[i] + pixels[i + 1] + pixels[i + 2];
      if (lum < darkest) {
        darkest = lum;
        color = `rgb(${pixels[i]}, ${pixels[i + 1]}, ${pixels[i + 2]})`;
      }
    }
    temples.set(key, color);
    return color;
  }

  function drawTemples(matrix, width, height, glassW, cy, cz, ratio) {
    const color = templeColor();
    const hingeX = glassW * 0.48;
    const earX = 8.05 * ratio;
    const yaw = Math.atan2(matrix[8], matrix[10]);
    const sides = [-1, 1];
    const projected = sides.map((side) => {
      if (yaw < -0.2 && side < 0) return null;
      if (yaw > 0.2 && side > 0) return null;
      const hinge = projectCanonical(matrix, [side * hingeX, cy - 0.05, cz - 0.35], width, height);
      const ear = projectCanonical(matrix, [side * earX, -0.55, -5.4], width, height);
      return hinge && ear ? { hinge, ear, span: dist(hinge, ear) } : null;
    });
    const frameA = projectCanonical(matrix, [-hingeX, cy, cz], width, height);
    const frameB = projectCanonical(matrix, [hingeX, cy, cz], width, height);
    const thick = Math.max(2.4, frameA && frameB ? dist(frameA, frameB) * 0.018 : 3);
    projected.forEach((temple) => {
      if (!temple || temple.span < 8) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = thick;
      ctx.lineCap = "round";
      ctx.globalAlpha = 0.94;
      ctx.beginPath();
      ctx.moveTo(temple.hinge[0], temple.hinge[1]);
      ctx.lineTo(temple.ear[0], temple.ear[1]);
      ctx.stroke();
      ctx.restore();
    });
  }

  function rememberShape(key) {
    if (key === pendingKey) pendingCount += 1;
    else {
      pendingKey = key;
      pendingCount = 1;
    }
    if (pendingCount >= 8 && stableKey !== key) {
      stableKey = key;
      const guide = GUIDES[key];
      const matches = options.products.filter((item) => (item.face_shapes || []).includes(guide.label) && item.stock > 0).slice(0, 3);
      const names = listJoin(matches.map((item) => productName(item.name)));
      advice.innerHTML = `<strong>${esc(t("faceIs", { shape: term(guide.label) }))}</strong><br>${esc(shapeAdvice(key, guide.advice))}${names ? `<br><br><b>${esc(t("fromCollection"))}</b> ${esc(names)}` : ""}`;
    }
  }

  function capture() {
    if (!canvas.width) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const box = root.querySelector("#shot-box");
      box.innerHTML = `<img class="shot" alt="${esc(t("shotAlt"))}" src="${url}"><a class="btn ghost block" style="margin-top:8px" href="${url}" download="moslem-tryon.jpg">${esc(t("savePhoto"))}</a>`;
    }, "image/jpeg", 0.92);
  }

  function select(id) {
    if (!products.some((item) => item.id === id)) return;
    currentId = id;
    paintPanel();
    document.title = t("tryonTitle", { name: productName(current().name) });
  }

  paintPanel();
  document.title = t("tryonTitle", { name: productName(current()?.name || t("tryon")) });

  return {
    select,
    destroy() {
      stopped = true;
      cancelAnimationFrame(raf);
      if (stream) stream.getTracks().forEach((track) => track.stop());
      stream = null;
      stage.replaceChildren();
    },
  };
}
