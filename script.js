// 【設定】ルーレットの項目と減速速度を変更する場所
const ROULETTE_CONFIG = {
  // items: 中心のポインターが選ぶ項目。改行には <br> を使用
  items: ["高級温泉旅行", "高級焼肉", "Chloéの財布", "あんスタに<br>10万円課金", "ボイトレ", "ギャンブル", "ハーゲンダッツ<br>10万円分"],
  // itemImgs: itemsと同じ順番の画像URL。文字と画像の間を空けるため、画像は文字の外側へ配置
  itemImgs: [
    { src: "/img/onsen.svg", },
    { src: "/img/niku.svg", width: 40, height: 40 },
    { src: "/img/saifu.svg", },
    { src: "/img/game.svg", },
    { src: "/img/mike.svg", width: 25, height: 25},
    { src: "/img/gamble.svg", width: 25, height: 25},
    { src: "/img/ice.svg", }
  ],
  // itemImgSize: 全画像共通のサイズ（幅, 高さ）。個別指定は itemImgs の要素を { src, width, height } にする
  itemImgSize: { width: 30, height: 30 },
  // itemImgColor: SVGの共通色。個別指定は itemImgs の要素を { src, color } にする
  itemImgColor: "#333",
  // itemImgRadius: 盤の中心から画像を置く位置（0.0〜1.0）。大きいほど外側
  itemImgRadius: 0.75,
  // frictionLevel: slow = 長め、normal = 標準、fast = 短め
  frictionLevel: "normal" // slow / normal / fast
};

// 【DOM参照】ルーレットを描画するキャンバスと操作ボタン
const canvas = document.getElementById("wheelCanvas");
const ctx = canvas.getContext("2d");
const startButton = document.getElementById("startButton");
const resultDisplay = document.getElementById("resultDisplay");
let rouletteState = "idle";
const itemImageCache = new Map();

// CSSのカスタムプロパティ（--wheel-*）を読み取る
function getCssColor(variableName, fallback) {
  const stage = document.getElementById("rouletteStage");
  return getComputedStyle(stage).getPropertyValue(variableName).trim() || fallback;
}

// 【扇の色】style.css の --wheel-slice-1 ～ --wheel-slice-8 を使用
function getColors(count) {
  const baseColors = Array.from({ length: 8 }, (_, index) =>
    getCssColor(`--wheel-slice-${index + 1}`, "#cccccc")
  );
  return baseColors.slice(0, count);
}

function expandHex(hex) {
  if (hex.length === 4) {
    return "#" + hex[1]+hex[1] + hex[2]+hex[2] + hex[3]+hex[3];
  }
  return hex;
}

// テキスト色を背景の明るさに合わせて黒または白にする
function getContrastYIQ(hexcolor) {
  hexcolor = expandHex(hexcolor);
  const r = parseInt(hexcolor.substr(1,2),16);
  const g = parseInt(hexcolor.substr(3,2),16);
  const b = parseInt(hexcolor.substr(5,2),16);
  const yiq = (r*299 + g*587 + b*114)/1000;
  const result = yiq >= 128 ? '#333' : '#333';
  // console.log(`背景色: ${hexcolor} → R:${r}, G:${g}, B:${b}, YIQ:${yiq.toFixed(2)} → 文字色: ${result}`);
  return result;
}

// 【HTMLタグ処理】items内の安全な書式タグだけを許可する
function createSafeLabelFragment(value) {
  const template = document.createElement("template");
  template.innerHTML = String(value);

  template.content.querySelectorAll("script, style, iframe, object, embed").forEach(node => node.remove());

  template.content.querySelectorAll("*").forEach(node => {
    if (!["BR", "B", "STRONG", "I", "EM", "SPAN"].includes(node.tagName)) {
      node.replaceWith(...node.childNodes);
      return;
    }

    [...node.attributes].forEach(attribute => node.removeAttribute(attribute.name));
  });

  return template.content;
}

// 【改行処理】キャンバス表示用に<br>を改行へ変換
function getLabelLines(value) {
  const fragment = createSafeLabelFragment(value);
  const container = document.createElement("div");
  container.appendChild(fragment);
  container.querySelectorAll("br").forEach(br => br.replaceWith("\n"));
  return container.textContent
    .replace(/\r/g, "")
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);
}

// 【結果表示】選ばれた項目を下部へHTMLとして表示
function setResultText(item) {
  resultDisplay.appendChild(createSafeLabelFragment(item));
}

// 【項目画像】文字の外側に表示するための設定解釈と読み込み
function getItemImageConfig(index) {
  const item = ROULETTE_CONFIG.itemImgs[index];
  if (!item) return null;
  const cssWidth = parseFloat(getCssColor("--wheel-item-image-width", "30"));
  const cssHeight = parseFloat(getCssColor("--wheel-item-image-height", "30"));
  const cssColor = getCssColor("--wheel-item-image-color", ROULETTE_CONFIG.itemImgColor || "#ffffff");

  if (typeof item === "string") {
    return {
      src: item,
      width: ROULETTE_CONFIG.itemImgSize?.width ?? cssWidth,
      height: ROULETTE_CONFIG.itemImgSize?.height ?? cssHeight,
      color: ROULETTE_CONFIG.itemImgColor ?? cssColor
    };
  }

  return {
    src: item.src,
    width: item.width ?? ROULETTE_CONFIG.itemImgSize?.width ?? cssWidth,
    height: item.height ?? ROULETTE_CONFIG.itemImgSize?.height ?? cssHeight,
    color: item.color ?? ROULETTE_CONFIG.itemImgColor ?? cssColor
  };
}

// SVGのfill/strokeを指定色へ置換。PNG・JPGは通常の画像読み込み。
function colorizeSvg(svgText, color) {
  let result = svgText.replace(
    /\b(fill|stroke)\s*=\s*(["'])([^"']*)\2/gi,
    (match, property, quote, value) => {
      const trimmed = value.trim().toLowerCase();
      if (trimmed === "none" || trimmed.startsWith("url(")) return match;
      return `${property}=${quote}${color}${quote}`;
    }
  );

  result = result.replace(
    /\b(fill|stroke)\s*:\s*([^;}"']+)/gi,
    (match, property, value) => {
      const trimmed = value.trim().toLowerCase();
      if (trimmed === "none" || trimmed.startsWith("url(")) return match;
      return `${property}:${color}`;
    }
  );

  return result.replace(/currentColor/gi, color);
}

function loadItemImage(config) {
  if (!config?.src) return null;
  const cacheKey = `${config.src}|${config.color || ""}`;
  if (itemImageCache.has(cacheKey)) return itemImageCache.get(cacheKey);

  const image = new Image();
  if (/\.svg(?:$|\?)/i.test(config.src) && config.color) {
    fetch(config.src)
      .then(response => {
        if (!response.ok) throw new Error(`SVG読み込み失敗: ${config.src}`);
        return response.text();
      })
      .then(svgText => {
        const coloredSvg = colorizeSvg(svgText, config.color);
        const blob = new Blob([coloredSvg], { type: "image/svg+xml" });
        const blobUrl = URL.createObjectURL(blob);
        image.onload = () => {
          URL.revokeObjectURL(blobUrl);
          if (rouletteState === "idle") drawWheel(ROULETTE_CONFIG.items, 0);
        };
        image.src = blobUrl;
      })
      .catch(error => console.error(error));
  } else {
    image.src = config.src;
  }

  image.onload = () => {
    if (rouletteState === "idle") {
      drawWheel(ROULETTE_CONFIG.items, 0);
    }
  };
  itemImageCache.set(cacheKey, image);
  return image;
}

function drawItemImage(ctx, image, x, y, width, height) {
  if (!image || !image.complete || image.naturalWidth === 0) return;

  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  ctx.drawImage(image, x - drawWidth / 2, y - drawHeight / 2, drawWidth, drawHeight);
}

// 【ポインター】ルーレット上部の矢印を描画
function drawPointer(ctx, centerX, centerY, radius) {
  // 三角形を上下反転（baseが上、tipが下）
  const baseY = centerY - radius * 1.12;
  const tipY = centerY - radius * 0.84;
  const pointerWidth = radius * 0.17;

  ctx.fillStyle = getCssColor("--wheel-pointer-color", "#ffb81a");
  ctx.beginPath();
  ctx.moveTo(centerX - pointerWidth / 2, baseY);
  ctx.lineTo(centerX, tipY);
  ctx.lineTo(centerX + pointerWidth / 2, baseY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = getCssColor("--wheel-pointer-tip-color", "#ef4d36");
  ctx.beginPath();
  ctx.moveTo(centerX - pointerWidth * 0.38, baseY);
  ctx.lineTo(centerX, tipY - radius * 0.08);
  ctx.lineTo(centerX + pointerWidth * 0.38, baseY);
  ctx.closePath();
  ctx.fill();
}

// 【台座】ルーレット下の台座と影を描画
function drawStand(ctx, centerX, centerY, radius) {
  ctx.fillStyle = getCssColor("--wheel-stand-shadow-color", "#9dcbd1");
  ctx.beginPath();
  ctx.ellipse(centerX, centerY + radius * 1.05, radius * 0.76, radius * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  const topY = centerY + radius * 0.72;
  const bottomY = centerY + radius * 1.01;
  ctx.fillStyle = getCssColor("--wheel-stand-color", "#163f5b");
  ctx.beginPath();
  ctx.moveTo(centerX - radius * 0.25, topY);
  ctx.lineTo(centerX + radius * 0.25, topY);
  ctx.lineTo(centerX + radius * 0.33, bottomY);
  ctx.lineTo(centerX - radius * 0.33, bottomY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = getCssColor("--wheel-stand-base-color", "#173852");
  ctx.fillRect(centerX - radius * 0.42, bottomY - radius * 0.02, radius * 0.84, radius * 0.08);
}

// 【ルーレット本体】外枠・扇・文字・ドット・中央ハブを描画
function drawWheel(items, startAngle) {
  const width = canvas.width = canvas.offsetWidth;
  const height = canvas.height = canvas.offsetHeight;
  const center = width / 2;
  const centerYPercent = parseFloat(getCssColor("--wheel-center-y", "43")) / 100;
  const radiusPercent = parseFloat(getCssColor("--wheel-radius", "38")) / 100;
  const centerY = height * centerYPercent;
  const radius = Math.min(width, height) * radiusPercent;
  const colors = getColors(items.length);
  const textColors = colors.map(c => getContrastYIQ(c));
  const slice = (2 * Math.PI) / items.length;

  ctx.clearRect(0, 0, width, height);

  // 台座と影
  drawStand(ctx, center, centerY, radius);

  // 外枠
  ctx.fillStyle = getCssColor("--wheel-outer-color", "#2e7895");
  ctx.beginPath();
  ctx.arc(center, centerY, radius, 0, Math.PI * 2);
  ctx.fill();

  // 中間リング
  ctx.fillStyle = getCssColor("--wheel-ring-color", "#1d5c78");
  ctx.beginPath();
  const ringRadius = Number(getCssColor("--wheel-ring-radius", "0.96"));
  ctx.arc(center, centerY, radius * ringRadius, 0, Math.PI * 2);
  ctx.fill();

  // 扇を囲む内側リング
  ctx.fillStyle = getCssColor("--wheel-face-ring-color", "#173f5b");
  ctx.beginPath();
  const faceRingRadius = Number(getCssColor("--wheel-face-ring-radius", "0.93"));
  ctx.arc(center, centerY, radius * faceRingRadius, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < items.length; i++) {
    const angle = startAngle - Math.PI / 2 - slice / 2 + i * slice;
    ctx.beginPath();
    ctx.moveTo(center, centerY);
    const innerRadius = Number(getCssColor("--wheel-inner-radius", "0.79"));
    ctx.arc(center, centerY, radius * innerRadius, angle, angle + slice);
    ctx.fillStyle = colors[i];
    ctx.fill();
    ctx.strokeStyle = getCssColor("--wheel-separator-color", "rgba(255,255,255,0.35)");
    ctx.lineWidth = Math.max(1, radius * 0.012);
    ctx.stroke();

    ctx.save();
    ctx.translate(center, centerY);
    ctx.rotate(angle + slice / 2);
    ctx.fillStyle = textColors[i];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // 文字位置と改行の間隔
    const labelRadius = radius * 0.48;
    const labelWeight = getCssColor("--wheel-label-font", "bold");
    ctx.font = `${labelWeight} ${Math.max(12, radius * 0.064)}px sans-serif`;
    const labelLines = getLabelLines(items[i]);
    const lineHeight = Math.max(14, radius * 0.075);
    const labelStartY = -((labelLines.length - 1) * lineHeight) / 2;
    labelLines.forEach((line, lineIndex) => {
      ctx.fillText(line, labelRadius, labelStartY + lineIndex * lineHeight);
    });

    // 文字より外側（radiusが大きい位置）へ項目画像を配置
    const imageConfig = getItemImageConfig(i);
    if (imageConfig) {
      const image = loadItemImage(imageConfig);
      const cssImageRadius = Number(getCssColor("--wheel-item-image-radius", "0.82"));
      const imageRadius = radius * (ROULETTE_CONFIG.itemImgRadius ?? cssImageRadius);
      drawItemImage(
        ctx,
        image,
        imageRadius,
        0,
        imageConfig.width,
        imageConfig.height
      );
    }
    ctx.restore();
  }

  // 外周ドット
  const dotCount = Number(getCssColor("--wheel-dot-count", "12"));
  ctx.fillStyle = getCssColor("--wheel-dot-color", "#eef6dc");
  const dotRadius = Number(getCssColor("--wheel-dot-radius", "0.025"));
  for (let i = 0; i < dotCount; i++) {
    const angle = i * Math.PI * 2 / dotCount;
    const dotPosition = Number(getCssColor("--wheel-dot-position", "0.95"));
    const dotX = center + Math.cos(angle) * radius * dotPosition;
    const dotY = centerY + Math.sin(angle) * radius * dotPosition;
    ctx.beginPath();
    ctx.arc(dotX, dotY, radius * dotRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  // 中央ハブ
  ctx.fillStyle = getCssColor("--wheel-hub-color", "#df3f36");
  ctx.beginPath();
  ctx.arc(center, centerY, radius * 0.105, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = getCssColor("--wheel-hub-center-color", "#1f5872");
  ctx.beginPath();
  ctx.arc(center, centerY, radius * 0.052, 0, Math.PI * 2);
  ctx.fill();

  drawPointer(ctx, center, centerY, radius);
}

// 【抽選処理】回転開始、ストップ、減速、選択結果の判定
function spinWheel(items, frictionLevel) {
  if (!Array.isArray(items) || items.length < 2) {
    throw new Error("ROULETTE_CONFIG.itemsには2つ以上の項目を設定してください");
  }

  // 回転角度と回転速度
  let startAngle = 0;
  let velocity = 0.12;
  let stopping = false;
  let stopStartedAt = 0;
  let initialStopVelocity = 0;
  // slow / normal / fast ごとの停止までの時間
  const stopDurationMap = { slow: 5000, normal: 3500, fast: 2500 };
  const stopDuration = stopDurationMap[frictionLevel] || 3500;

  function animateWheel() {
    // 次のフレームを描画
    const slice = (2 * Math.PI) / items.length;
    drawWheel(items, startAngle);

    startAngle += velocity;
    if (stopping) {
      const elapsed = performance.now() - stopStartedAt;
      const progress = Math.min(elapsed / stopDuration, 1);
      // 二乗カーブで徐々に減速する
      velocity = initialStopVelocity * Math.pow(1 - progress, 2);
    }

    if (stopping && performance.now() - stopStartedAt >= stopDuration) {
      startAngle += velocity;
      const normalizedStart = ((startAngle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const pointerOffset = (slice / 2 - normalizedStart + 2 * Math.PI) % (2 * Math.PI);
      // 上部ポインターの位置から選択項目を計算
      const chosen = Math.floor(pointerOffset / slice);
      resultDisplay.className = "resultDisp";
      setResultText(items[chosen]);
      startButton.disabled = true;
      startButton.textContent = "ストップ";
      rouletteState = "stopped";
    } else {
      requestAnimationFrame(animateWheel);
    }
  }

  rouletteState = "spinning";
  startButton.textContent = "ストップ";
  resultDisplay.textContent = "";
  animateWheel();

  return () => {
    if (rouletteState === "spinning") {
      stopping = true;
      stopStartedAt = performance.now();
      initialStopVelocity = velocity;
      rouletteState = "stopping";
      startButton.className = "btn-stop";
      startButton.textContent = "抽選中...";
    }
  };
}

// 初期表示は停止状態でルーレットを1回描画
drawWheel(
  ROULETTE_CONFIG.items,
  0
);

let stopWheel = null;

startButton.addEventListener("click", () => {
  // 初回はスタート、回転中はストップへ切り替える
  if (rouletteState === "idle") {
    stopWheel = spinWheel(
      ROULETTE_CONFIG.items,
      ROULETTE_CONFIG.frictionLevel
    );
  } else if (rouletteState === "spinning") {
    stopWheel();
  }
});

// 背景アニメーション
"use strict";

  // background animation
  (function() {

    var Base, Particle, canvas, colors, context, draw, drawables, i, mouseX, mouseY, mouseVX, mouseVY, rand, update, click, min, max, colors, particles;

    min = 1;
    max = 8;
    particles = 200;
    colors = ["235,230,152", "255,252,224", "156,138,37", "255,255,255"];

    rand = function(a, b) {
      return Math.random() * (b - a) + a;
    };

    Particle = (function() {
      function Particle() {
        this.reset();
      }

      Particle.prototype.reset = function() {
        this.color = colors[~~(Math.random()*colors.length)];
        this.radius = rand(min, max);
        this.x = rand(0, canvas.width);
        this.y = rand(-20, canvas.height*0.5);
        this.vx = -5 + Math.random()*10;
        this.vy = 0.7 * this.radius;
        this.valpha = rand(0.02, 0.09);
        this.opacity = 0;
        this.life = 0;
        this.onupdate = undefined;
        this.type = "dust";
      };

      Particle.prototype.update = function() {
        this.x = (this.x + this.vx/3);
        this.y = (this.y + this.vy/3);

        if(this.opacity >=1 && this.valpha > 0) this.valpha *=-1;
        this.opacity += this.valpha/3;
        this.life += this.valpha/3;

        if(this.type === "dust")
          this.opacity = Math.min(1, Math.max(0, this.opacity));
        else
          this.opacity = 1;

        if(this.onupdate) this.onupdate();
        if(this.life < 0 || this.radius <= 0 || this.y > canvas.height){
          this.onupdate = undefined;
          this.reset();
        }
      };

      Particle.prototype.draw = function(c) {
        c.strokeStyle = "rgba(" + this.color + ", " + Math.min(this.opacity, 0.85) + ")";
        c.fillStyle = "rgba(" + this.color + ", " + Math.min(this.opacity, 0.65) + ")";
        c.beginPath();
        c.arc(this.x, this.y, this.radius, 2 * Math.PI, false);
        c.fill();
        c.stroke();
      };

      return Particle;

    })();

    mouseVX = mouseVY = mouseX = mouseY = 0;

    canvas = document.createElement("canvas");
    canvas.id = "bgCanvas";
    canvas.setAttribute("aria-hidden", "true");
    document.getElementById("bg").prepend(canvas);
    context = canvas.getContext("2d");
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    drawables = (function() {
      var _i, _results;
      _results = [];
      for (i = _i = 1; _i <= particles; i = ++_i) {
        _results.push(new Particle);
      }
      return _results;
    })();

    draw = function() {
      var d, _i, _len;
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      context.clearRect(0, 0, canvas.width, canvas.height)

      for (_i = 0, _len = drawables.length; _i < _len; _i++) {
        d = drawables[_i];
        d.draw(context);
      }
    };

    update = function() {
      var d, _i, _len, _results;
      _results = [];
      for (_i = 0, _len = drawables.length; _i < _len; _i++) {
        d = drawables[_i];
        _results.push(d.update());
      }
      return _results;
    };

    document.onmousemove = function(e) {
      mouseVX = mouseX;
      mouseVY = mouseY;
      mouseX = ~~e.pageX;
      mouseY = ~~e.pageY;
      mouseVX = ~~((mouseVX - mouseX)/2);
      mouseVY = ~~((mouseVY - mouseY)/2);

    };

    window.addEventListener('resize', draw, false);
    setInterval(draw, 1000 / 30);
    setInterval(update, 1000 / 60);
  }).call(this);