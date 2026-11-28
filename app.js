(() => {
  "use strict";

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const numberFormat = new Intl.NumberFormat();
  const imageBase = "https://assets.uberdesigner.ai/alpha-project/";
  const frameCount = 120;
  const canvas = document.getElementById("scene-gl");
  const fallbackCanvas = document.getElementById("scene-fallback");
  const preloader = document.getElementById("preloader");
  const preloaderCount = document.getElementById("preloader-count");
  const preloaderBar = document.getElementById("preloader-bar");
  const progressBar = document.querySelector(".scene-progress span");
  const scene = document.querySelector(".scene");
  const sceneStates = [...document.querySelectorAll("[data-scene-state]")];
  const images = new Array(frameCount);
  const depths = new Array(frameCount);
  const frameReady = new Array(frameCount).fill(false);
  let loadedFrames = 0;
  let activeFrame = -1;
  let animationFrame = 0;
  let renderScene = () => {};
  let revealObserver = null;
  let config = null;
  let toastTimer = 0;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const padFrame = (index) => String(index).padStart(3, "0");

  function setPreloaderProgress(value) {
    const percent = Math.round(clamp(value, 0, 100));
    preloaderCount.textContent = String(percent);
    preloaderBar.style.width = `${percent}%`;
  }

  function sizeCanvas(target) {
    const bounds = target.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
    const width = Math.max(1, Math.round(bounds.width * ratio));
    const height = Math.max(1, Math.round(bounds.height * ratio));
    if (target.width !== width || target.height !== height) {
      target.width = width;
      target.height = height;
      return true;
    }
    return false;
  }

  function createProceduralCave() {
    const source = document.createElement("canvas");
    const depth = document.createElement("canvas");
    source.width = depth.width = 1200;
    source.height = depth.height = 800;
    const context = source.getContext("2d");
    const depthContext = depth.getContext("2d");

    const sky = context.createLinearGradient(0, 0, 0, 800);
    sky.addColorStop(0, "#102e4c");
    sky.addColorStop(0.48, "#173d5c");
    sky.addColorStop(1, "#071522");
    context.fillStyle = sky;
    context.fillRect(0, 0, 1200, 800);

    const glow = context.createRadialGradient(600, 355, 30, 600, 390, 600);
    glow.addColorStop(0, "rgba(147,204,245,.74)");
    glow.addColorStop(0.36, "rgba(58,126,180,.33)");
    glow.addColorStop(1, "rgba(2,8,16,.22)");
    context.fillStyle = glow;
    context.fillRect(0, 0, 1200, 800);

    const archPaths = [
      { inset: -100, color: "#06101c", width: 220 },
      { inset: 50, color: "#0a1927", width: 80 },
      { inset: 185, color: "#10283b", width: 43 },
      { inset: 290, color: "#1d4663", width: 22 },
      { inset: 390, color: "#38739a", width: 12 }
    ];
    archPaths.forEach((arch, index) => {
      context.beginPath();
      context.ellipse(600, 405, 550 - arch.inset, 470 - arch.inset * 0.65, 0, Math.PI, Math.PI * 2);
      context.lineTo(1150 - arch.inset, 800);
      context.lineTo(50 + arch.inset, 800);
      context.closePath();
      context.fillStyle = arch.color;
      context.fill();
      context.lineWidth = arch.width;
      context.strokeStyle = index < 2 ? "rgba(126,185,224,.13)" : "rgba(168,222,255,.2)";
      context.stroke();
    });

    context.beginPath();
    context.ellipse(600, 427, 140, 180, 0, 0, Math.PI * 2);
    context.fillStyle = "rgba(172,220,250,.64)";
    context.shadowColor = "rgba(93,169,223,.52)";
    context.shadowBlur = 60;
    context.fill();
    context.shadowBlur = 0;
    const water = context.createLinearGradient(0, 560, 0, 800);
    water.addColorStop(0, "rgba(93,164,203,.43)");
    water.addColorStop(1, "rgba(8,21,34,.9)");
    context.fillStyle = water;
    context.fillRect(0, 560, 1200, 240);
    context.strokeStyle = "rgba(195,232,255,.26)";
    context.lineWidth = 2;
    for (let row = 0; row < 7; row += 1) {
      context.beginPath();
      context.moveTo(0, 584 + row * 32);
      context.bezierCurveTo(320, 570 + row * 32, 820, 613 + row * 32, 1200, 582 + row * 32);
      context.stroke();
    }
    for (let i = 0; i < 95; i += 1) {
      const x = (i * 193) % 1200;
      const y = 90 + ((i * 97) % 520);
      const radius = 1 + ((i * 7) % 6);
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fillStyle = `rgba(202,235,255,${0.04 + (i % 5) * 0.025})`;
      context.fill();
    }

    const depthGradient = depthContext.createRadialGradient(600, 400, 130, 600, 400, 680);
    depthGradient.addColorStop(0, "#292929");
    depthGradient.addColorStop(0.35, "#858585");
    depthGradient.addColorStop(1, "#f5f5f5");
    depthContext.fillStyle = depthGradient;
    depthContext.fillRect(0, 0, 1200, 800);
    return { image: source, depth };
  }

  const proceduralCave = createProceduralCave();

  function setupWebGL() {
    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: "high-performance"
    });
    if (!gl) {
      fallbackCanvas.style.display = "block";
      const ctx = fallbackCanvas.getContext("2d");
      renderScene = (progress, time) => drawFallback(ctx, progress, time);
      sizeCanvas(fallbackCanvas);
      drawFallback(ctx, 0, 0);
      return false;
    }

    const vertexSource = `
      attribute vec2 position;
      varying vec2 uv;
      void main() {
        uv = position * 0.5 + 0.5;
        gl_Position = vec4(position, 0.0, 1.0);
      }
    `;
    const fragmentSource = `
      precision mediump float;
      varying vec2 uv;
      uniform sampler2D frameTexture;
      uniform sampler2D depthTexture;
      uniform vec2 resolution;
      uniform float scrollProgress;
      uniform float meltProgress;
      uniform float elapsed;
      uniform float hasDepth;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 centered = uv * 2.0 - 1.0;
        float depth = mix(0.5, texture2D(depthTexture, uv).r, hasDepth);
        vec2 parallax = centered * (0.008 + scrollProgress * 0.018) * depth;
        vec2 sampleUv = uv + parallax;
        vec4 color = texture2D(frameTexture, sampleUv);
        float grain = noise(uv * resolution * 0.42 + elapsed * 0.09);
        color.rgb += (grain - 0.5) * 0.025;
        color.rgb *= 1.0 + scrollProgress * 0.08;
        gl_FragColor = color;
      }
    `;

    function compileShader(type, source) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("Unable to create WebGL shader.");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const message = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(`WebGL shader compilation failed: ${message}`);
      }
      return shader;
    }

    let program;
    try {
      const vertex = compileShader(gl.VERTEX_SHADER, vertexSource);
      const fragment = compileShader(gl.FRAGMENT_SHADER, fragmentSource);
      program = gl.createProgram();
      if (!program) throw new Error("Unable to create WebGL program.");
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(`WebGL program link failed: ${gl.getProgramInfoLog(program)}`);
      }
    } catch (error) {
      console.info("WebGL renderer unavailable; using the procedural ice-cave canvas.", error);
      fallbackCanvas.style.display = "block";
      const ctx = fallbackCanvas.getContext("2d");
      renderScene = (progress, time) => drawFallback(ctx, progress, time);
      sizeCanvas(fallbackCanvas);
      drawFallback(ctx, 0, 0);
      return false;
    }

    const positions = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positions);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const positionLocation = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    const frameTexture = gl.createTexture();
    const depthTexture = gl.createTexture();
    if (!frameTexture || !depthTexture) throw new Error("Unable to create scene textures.");
    [frameTexture, depthTexture].forEach((texture, index) => {
      gl.activeTexture(index === 0 ? gl.TEXTURE0 : gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, "frameTexture"), 0);
    gl.uniform1i(gl.getUniformLocation(program, "depthTexture"), 1);

    function upload(texture, image, unit) {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    }

    renderScene = (progress, time) => {
      sizeCanvas(canvas);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      gl.uniform2f(gl.getUniformLocation(program, "resolution"), canvas.width, canvas.height);
      gl.uniform1f(gl.getUniformLocation(program, "scrollProgress"), progress);
      gl.uniform1f(gl.getUniformLocation(program, "elapsed"), time);
      const selectedFrame = reducedMotion ? 0 : Math.round(progress * (frameCount - 1));
      const usableFrame = frameReady[selectedFrame] ? selectedFrame : (frameReady[0] ? 0 : -1);
      if (usableFrame !== activeFrame) {
        const image = usableFrame >= 0 ? images[usableFrame] : proceduralCave.image;
        const depthImage = usableFrame >= 0 && depths[usableFrame] ? depths[usableFrame] : proceduralCave.depth;
        upload(frameTexture, image, gl.TEXTURE0);
        upload(depthTexture, depthImage, gl.TEXTURE1);
        gl.uniform1f(gl.getUniformLocation(program, "hasDepth"), depthImage ? 1 : 0);
        activeFrame = usableFrame;
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    return true;
  }

  function drawFallback(ctx, progress, time) {
    if (!ctx) return;
    sizeCanvas(fallbackCanvas);
    const width = fallbackCanvas.width;
    const height = fallbackCanvas.height;
    const source = frameReady[0] ? images[0] : proceduralCave.image;
    const sourceDepth = frameReady[0] ? depths[0] : proceduralCave.depth;
    const zoom = 1 + (reducedMotion ? 0 : progress * 0.035);
    const sourceRatio = source.width / source.height;
    const canvasRatio = width / height;
    let drawWidth = width;
    let drawHeight = height;
    if (sourceRatio > canvasRatio) drawWidth = height * sourceRatio;
    else drawHeight = width / sourceRatio;
    drawWidth *= zoom;
    drawHeight *= zoom;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(source, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    if (!reducedMotion) {
      const offsetX = Math.sin(time * 0.15) * 2;
      ctx.globalAlpha = 0.06;
      ctx.globalCompositeOperation = "screen";
      ctx.drawImage(sourceDepth, offsetX, 0, width, height);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    }
  }

  function startScene() {
    if (reducedMotion) {
      setPreloaderProgress(100);
      preloader.classList.add("is-hidden");
      return;
    }
    preloader.classList.add("is-melting");
    window.setTimeout(() => preloader.classList.add("is-hidden"), 1550);
  }

  function preloadFrames() {
    return new Promise((resolve) => {
      let completed = 0;
      let firstResolved = false;
      let meltStarted = false;
      const frameZeroTimer = window.setTimeout(() => {
        if (!frameReady[0] && !firstResolved) {
          firstResolved = true;
          console.info("Cave frame 0 did not load within 8 seconds; using the procedural scene.");
          startScene();
          resolve();
        }
      }, 8000);

      function settleFirstFrame() {
        if (firstResolved) return;
        firstResolved = true;
        window.clearTimeout(frameZeroTimer);
        startScene();
        resolve();
      }

      for (let i = 0; i < frameCount; i += 1) {
        const frame = new Image();
        const depth = new Image();
        frame.crossOrigin = "anonymous";
        depth.crossOrigin = "anonymous";
        images[i] = frame;
        depths[i] = depth;
        frame.onload = () => {
          frameReady[i] = true;
          loadedFrames += 1;
          completed += 1;
          setPreloaderProgress((completed / frameCount) * 78);
          if (i === 0) settleFirstFrame();
        };
        frame.onerror = () => {
          completed += 1;
          setPreloaderProgress((completed / frameCount) * 78);
          if (i === 0) settleFirstFrame();
        };
        depth.onload = () => {
          if (i === 0 && frameReady[0]) renderScene(0, 0);
        };
        frame.src = `${imageBase}cave-${padFrame(i)}.jpg`;
        depth.src = `${imageBase}depth-${padFrame(i)}.webp`;
      }
      if (frameReady[0]) settleFirstFrame();
      window.setTimeout(() => {
        if (!meltStarted) {
          meltStarted = true;
          setPreloaderProgress(100);
        }
      }, 8000);
    });
  }

  function activatePreloader() {
    let value = 0;
    const started = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = (performance.now() - started) / 1000;
      const target = Math.min(92, loadedFrames / frameCount * 75 + Math.min(elapsed * 4, 16));
      value = Math.max(value, target);
      setPreloaderProgress(value);
      if (preloader.classList.contains("is-melting") || preloader.classList.contains("is-hidden")) {
        window.clearInterval(timer);
        setPreloaderProgress(100);
      }
    }, 90);
  }

  function updateScene() {
    const bounds = scene.getBoundingClientRect();
    const total = Math.max(1, scene.offsetHeight - window.innerHeight);
    const progress = clamp(-bounds.top / total, 0, 1);
    const state = progress < 0.24 ? "hero" : progress < 0.49 ? "mid" : progress < 0.77 ? "cards" : "final";
    scene.classList.toggle("is-mid", state === "mid");
    scene.classList.toggle("is-cards", state === "cards");
    scene.classList.toggle("is-final", state === "final");
    sceneStates.forEach((element) => {
      const active = element.dataset.sceneState === state;
      element.setAttribute("aria-hidden", String(!active));
    });
    progressBar.style.width = `${progress * 100}%`;
    renderScene(progress, performance.now() / 1000);
    animationFrame = window.requestAnimationFrame(updateScene);
  }

  function initCursor() {
    if (window.matchMedia("(pointer: fine)").matches && !reducedMotion) {
      const cursor = document.querySelector(".cursor");
      const label = cursor.querySelector(".cursor-label");
      let pointerX = 0;
      let pointerY = 0;
      let cursorX = 0;
      let cursorY = 0;
      let cursorRaf = 0;
      document.addEventListener("pointermove", (event) => {
        pointerX = event.clientX;
        pointerY = event.clientY;
        cursor.classList.add("is-visible");
        if (!cursorRaf) cursorRaf = window.requestAnimationFrame(moveCursor);
      }, { passive: true });

      function moveCursor() {
        cursorX += (pointerX - cursorX) * 0.28;
        cursorY += (pointerY - cursorY) * 0.28;
        cursor.style.transform = `translate3d(${cursorX}px, ${cursorY}px, 0) translate(-50%, -50%)`;
        if (Math.abs(pointerX - cursorX) + Math.abs(pointerY - cursorY) > 0.5) {
          cursorRaf = window.requestAnimationFrame(moveCursor);
        } else {
          cursorRaf = 0;
        }
      }

      document.addEventListener("pointerover", (event) => {
        const target = event.target instanceof Element ? event.target.closest("[data-cursor-label]") : null;
        cursor.classList.toggle("is-active", Boolean(target));
        label.textContent = target ? target.dataset.cursorLabel : "";
      });
      document.addEventListener("pointerleave", () => cursor.classList.remove("is-visible"));
    }
  }

  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 2400);
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function makeSafeLink(href, label, className, cursorLabel) {
    let url;
    try {
      url = new URL(href);
    } catch (error) {
      console.info("Skipping an invalid portfolio link.", error);
      return null;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      console.info("Skipping a portfolio link with an unsupported URL scheme.");
      return null;
    }
    const link = makeElement("a", className, label);
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    if (cursorLabel) link.dataset.cursorLabel = cursorLabel;
    return link;
  }

  function renderProjects(projects, filter = "all") {
    const grid = document.getElementById("project-grid");
    grid.replaceChildren();
    const categoryMap = {
      "Discord Bot": "discord-bot",
      "Web Dev": "web-dev",
      "Java Dev": "java",
      Java: "java"
    };
    const categoryLabels = {
      "discord-bot": "Discord Bot",
      "web-dev": "Web Dev",
      java: "Java"
    };
    const completedProjects = projects
      .filter((project) => project.status === "Completed")
      .map((project) => {
        const category = categoryMap[project.category] || project.category;
        return {
          ...project,
          category,
          categoryLabel: project.categoryLabel || categoryLabels[category] || project.category,
          tags: project.tags || project.tech || []
        };
      });
    const visibleProjects = filter === "all" ? completedProjects : completedProjects.filter((project) => project.category === filter);
    const emptyState = document.getElementById("projects-empty");
    const filters = document.getElementById("project-filters");
    emptyState.hidden = completedProjects.length > 0;
    filters.hidden = completedProjects.length === 0;
    if (completedProjects.length > 0 && visibleProjects.length === 0) {
      emptyState.textContent = "No completed projects in this category yet.";
      emptyState.hidden = false;
    } else {
      emptyState.textContent = "Completed projects will appear here.";
    }
    visibleProjects.forEach((project, index) => {
      const card = makeElement("article", "project-card reveal");
      card.style.animationDelay = `${Math.min(index * 45, 220)}ms`;
      const top = makeElement("div", "project-card-top");
      top.append(
        makeElement("span", "category-badge", project.categoryLabel),
        makeElement("span", "status-badge", project.status)
      );
      top.lastElementChild.dataset.status = project.status;
      const title = makeElement("h3", "", project.title);
      const description = makeElement("p", "", project.description);
      const tags = makeElement("div", "tag-list project-tags");
      (project.tags || []).forEach((tag) => tags.append(makeElement("span", "tag", tag)));
      const actions = makeElement("div", "project-actions");
      if (project.repoUrl) {
        const repoLink = makeSafeLink(project.repoUrl, "GitHub Repo ↗", "text-link", "GitHub");
        if (repoLink) actions.append(repoLink);
      }
      if (project.demoUrl) {
        const demoLink = makeSafeLink(project.demoUrl, "Live Demo ↗", "text-link", "View");
        if (demoLink) actions.append(demoLink);
      }
      card.append(top, title, description, tags, actions);
      grid.append(card);
      if (revealObserver) revealObserver.observe(card);
    });
    updateProjectCounts(completedProjects, filter);
  }

  function updateProjectCounts(projects, activeFilter) {
    const counts = {
      all: projects.length,
      java: projects.filter((project) => project.category === "java").length,
      "web-dev": projects.filter((project) => project.category === "web-dev").length,
      "discord-bot": projects.filter((project) => project.category === "discord-bot").length
    };
    Object.entries(counts).forEach(([key, value]) => {
      const element = document.getElementById(`count-${key}`);
      if (element) element.textContent = String(value).padStart(2, "0");
    });
    document.querySelectorAll(".filter-pill").forEach((button) => {
      const active = button.dataset.filter === activeFilter;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
      button.onclick = () => {
        const selected = button.dataset.filter;
        renderProjects(projects, selected);
      };
    });
  }

  function renderCertificates(certificates) {
    const grid = document.getElementById("certificate-grid");
    grid.replaceChildren();
    const earnedCertificates = certificates.filter((certificate) => certificate.status === "Earned");
    const emptyState = document.getElementById("certificates-empty");
    emptyState.hidden = earnedCertificates.length > 0;
    earnedCertificates.forEach((certificate) => {
      const card = makeElement("article", "certificate-card reveal");
      card.append(createCertificateArtwork(certificate));
      card.append(
        makeElement("p", "issuer", certificate.issuer),
        makeElement("h3", "", certificate.title)
      );
      const meta = makeElement("div", "certificate-meta");
      meta.append(
        makeElement("span", "tag", certificate.category),
        makeElement("span", "status-badge", certificate.status)
      );
      meta.lastElementChild.dataset.status = certificate.status;
      const verifyLink = makeSafeLink(certificate.verifyUrl, "Verify ↗", "text-link certificate-verify", "View");
      card.append(meta);
      if (verifyLink) card.append(verifyLink);
      grid.append(card);
      if (revealObserver) revealObserver.observe(card);
    });
  }

  function createCertificateArtwork(certificate) {
    const artwork = makeElement("div", "certificate-artwork");
    const showIllustration = () => {
      const svgNamespace = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(svgNamespace, "svg");
      svg.setAttribute("viewBox", "0 0 640 250");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", `${certificate.issuer} ${certificate.title} credential artwork`);

      const background = document.createElementNS(svgNamespace, "rect");
      background.setAttribute("width", "640");
      background.setAttribute("height", "250");
      background.setAttribute("rx", "24");
      background.setAttribute("fill", "#0b1b2b");
      svg.append(background);

      const frame = document.createElementNS(svgNamespace, "rect");
      frame.setAttribute("x", "10");
      frame.setAttribute("y", "10");
      frame.setAttribute("width", "620");
      frame.setAttribute("height", "230");
      frame.setAttribute("rx", "18");
      frame.setAttribute("fill", "none");
      frame.setAttribute("stroke", "rgba(151, 199, 245, .45)");
      svg.append(frame);

      const seal = document.createElementNS(svgNamespace, "circle");
      seal.setAttribute("cx", "112");
      seal.setAttribute("cy", "125");
      seal.setAttribute("r", "60");
      seal.setAttribute("fill", "rgba(97, 166, 246, .12)");
      seal.setAttribute("stroke", "#61a6f6");
      seal.setAttribute("stroke-width", "3");
      svg.append(seal);

      const sealText = document.createElementNS(svgNamespace, "text");
      sealText.setAttribute("x", "112");
      sealText.setAttribute("y", "140");
      sealText.setAttribute("text-anchor", "middle");
      sealText.setAttribute("fill", "#b8dcff");
      sealText.setAttribute("font-size", "48");
      sealText.textContent = "✓";
      svg.append(sealText);

      const label = document.createElementNS(svgNamespace, "text");
      label.setAttribute("x", "205");
      label.setAttribute("y", "82");
      label.setAttribute("fill", "#91c5fa");
      label.setAttribute("font-size", "17");
      label.setAttribute("font-family", "Arial, sans-serif");
      label.setAttribute("letter-spacing", "4");
      label.textContent = "CREDENTIAL BADGE";
      svg.append(label);

      const issuer = document.createElementNS(svgNamespace, "text");
      issuer.setAttribute("x", "205");
      issuer.setAttribute("y", "119");
      issuer.setAttribute("fill", "rgba(255,255,255,.63)");
      issuer.setAttribute("font-size", "18");
      issuer.setAttribute("font-family", "Arial, sans-serif");
      issuer.textContent = certificate.issuer;
      svg.append(issuer);

      const title = document.createElementNS(svgNamespace, "text");
      title.setAttribute("x", "205");
      title.setAttribute("y", "160");
      title.setAttribute("fill", "#ffffff");
      title.setAttribute("font-size", "23");
      title.setAttribute("font-family", "Arial, sans-serif");
      title.setAttribute("font-weight", "600");
      title.setAttribute("textLength", "400");
      title.setAttribute("lengthAdjust", "spacingAndGlyphs");
      title.textContent = certificate.title;
      svg.append(title);
      artwork.replaceChildren(svg);
    };

    if (!certificate.imageUrl) {
      showIllustration();
      return artwork;
    }

    let imageUrl;
    try {
      imageUrl = new URL(certificate.imageUrl);
    } catch (error) {
      console.info("Invalid certificate artwork URL; using generated credential artwork.", error);
      showIllustration();
      return artwork;
    }
    if (imageUrl.protocol !== "https:" && imageUrl.protocol !== "http:") {
      console.info("Unsupported certificate artwork URL; using generated credential artwork.");
      showIllustration();
      return artwork;
    }

    const image = makeElement("img");
    image.src = imageUrl.href;
    image.alt = `${certificate.issuer} badge for ${certificate.title}`;
    image.loading = "lazy";
    image.addEventListener("error", showIllustration, { once: true });
    artwork.append(image);
    return artwork;
  }

  async function loadConfig() {
    const response = await fetch(`portfolio.json?v=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`portfolio.json returned ${response.status}`);
    return response.json();
  }

  function applyConfig(data) {
    const profile = data.profile || {};
    config = {
      ...data,
      profile: {
        bio: profile.bio || "Java backend, web and Discord bot developer building reliable software.",
        location: profile.location || "",
        languages: Array.isArray(profile.languages) ? profile.languages : ["Java", "TypeScript"],
        discordAvailability: profile.discordAvailability || "offline",
        discordStatus: profile.discordStatus || "Usually around building something."
      }
    };
    if (!Array.isArray(config.projects) || !Array.isArray(config.certificates)) {
      throw new Error("portfolio.json must include projects and certificates arrays.");
    }
    document.title = `${data.githubUsername}.dev — Developer Portfolio`;
    document.getElementById("availability-status").textContent = data.availabilityStatus;
    document.querySelectorAll(".wordmark > span").forEach((wordmark) => {
      wordmark.firstChild.textContent = data.githubUsername;
    });
    const githubLink = document.querySelector(".github-card .profile-card-actions a");
    githubLink.href = `https://github.com/${encodeURIComponent(data.githubUsername)}`;
    githubLink.textContent = "Open GitHub ";
    githubLink.append(makeElement("span", "", "↗"));
    document.getElementById("github-avatar").src = `https://github.com/${encodeURIComponent(data.githubUsername)}.png?size=240`;
    document.getElementById("github-avatar").alt = `GitHub avatar for ${data.githubUsername}`;
    document.getElementById("github-name").textContent = data.githubUsername;
    document.querySelector(".github-card .handle").firstChild.textContent = `@${data.githubUsername} `;
    document.getElementById("discord-name").textContent = data.discordHandle;
    document.getElementById("discord-handle").textContent = `@${data.discordHandle}`;
    document.getElementById("discord-avatar").alt = `Discord avatar for ${data.discordHandle}`;
    document.getElementById("discord-status-message").textContent = config.profile.discordStatus;
    const staticStatus = ["online", "idle", "dnd", "offline"].includes(config.profile.discordAvailability)
      ? config.profile.discordAvailability
      : "offline";
    document.querySelector(".discord-card").dataset.status = staticStatus;
    document.getElementById("discord-avatar-ring").dataset.status = staticStatus;
    document.querySelector(".discord-status").dataset.status = staticStatus;
    document.getElementById("discord-status-text").textContent = staticStatus === "dnd"
      ? "Do not disturb"
      : `${staticStatus[0].toUpperCase()}${staticStatus.slice(1)}`;
    document.getElementById("github-bio").textContent = config.profile.bio;
    document.getElementById("github-location").textContent = config.profile.location;
    const languages = document.getElementById("github-languages");
    languages.replaceChildren();
    config.profile.languages.slice(0, 5).forEach((language) => languages.append(makeElement("span", "tag", language)));
    renderProjects(config.projects);
    renderCertificates(config.certificates);
    document.getElementById("copy-discord").textContent = `Copy @${data.discordHandle} `;
    document.getElementById("copy-discord").append(makeElement("span", "", "⧉"));
    document.getElementById("current-year").textContent = String(new Date().getFullYear());
  }

  async function fetchJson(url) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 9000);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      return await response.json();
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function loadGithubProfile() {
    const username = config.githubUsername;
    const root = `https://api.github.com/users/${encodeURIComponent(username)}`;
    try {
      const [user, repos] = await Promise.all([
        fetchJson(root),
        fetchJson(`${root}/repos?sort=updated&per_page=6`)
      ]);
      if (!Array.isArray(repos)) throw new Error("GitHub repository response was not a list.");
      document.getElementById("github-name").textContent = user.name || user.login || username;
      document.querySelector(".github-card .handle").firstChild.textContent = `@${user.login || username} `;
        document.getElementById("github-bio").textContent = user.bio || config.profile.bio;
      document.getElementById("github-avatar").src = user.avatar_url || `https://github.com/${encodeURIComponent(username)}.png?size=240`;
      document.getElementById("github-repos").textContent = numberFormat.format(user.public_repos || 0);
      document.getElementById("github-followers").textContent = numberFormat.format(user.followers || 0);
      document.getElementById("github-stars").textContent = numberFormat.format(repos.reduce((sum, repo) => sum + (repo.stargazers_count || 0), 0));
      document.getElementById("github-location").textContent = user.location || config.profile.location || "";
      const languageCounts = new Map();
      repos.forEach((repo) => {
        if (repo.language) languageCounts.set(repo.language, (languageCounts.get(repo.language) || 0) + 1);
      });
      const languages = [...languageCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([language]) => language);
      const languageContainer = document.getElementById("github-languages");
      languageContainer.replaceChildren();
      (languages.length ? languages : config.profile.languages).slice(0, 5).forEach((language) => {
        languageContainer.append(makeElement("span", "tag", language));
      });
      document.getElementById("github-updated").textContent = "Live from GitHub";
    } catch (error) {
      document.getElementById("github-name").textContent = username;
      document.getElementById("github-bio").textContent = config.profile.bio;
      document.getElementById("github-repos").textContent = "—";
      document.getElementById("github-followers").textContent = "—";
      document.getElementById("github-stars").textContent = "—";
      document.getElementById("github-updated").textContent = "Profile fallback";
      console.info("GitHub profile unavailable; showing configured portfolio details.", error);
    }
  }

  function discordAvatarUrl(user) {
    if (user && user.avatar && user.id) {
      const extension = user.avatar.startsWith("a_") ? "gif" : "png";
      return `https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${encodeURIComponent(user.avatar)}.${extension}?size=256`;
    }
    const index = user && Number.isInteger(user.discriminator) ? Number(user.discriminator) % 5 : 0;
    return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
  }

  function renderDiscordPresence(presence) {
    const status = ["online", "idle", "dnd", "offline"].includes(presence.discord_status) ? presence.discord_status : "offline";
    const card = document.querySelector(".discord-card");
    card.dataset.status = status;
    document.getElementById("discord-avatar-ring").dataset.status = status;
    const statusElement = document.querySelector(".discord-status");
    statusElement.dataset.status = status;
    document.getElementById("discord-status-text").textContent = status === "dnd" ? "Do not disturb" : `${status[0].toUpperCase()}${status.slice(1)}`;

    const user = presence.discord_user;
    if (user) {
      document.getElementById("discord-name").textContent = user.global_name || user.display_name || user.username || config.discordHandle;
      document.getElementById("discord-handle").textContent = `@${config.discordHandle}`;
      document.getElementById("discord-avatar").src = discordAvatarUrl(user);
    }

    const activities = Array.isArray(presence.activities) ? presence.activities : [];
    const customStatus = activities.find((activity) => activity.type === 4 && activity.state);
    document.getElementById("discord-status-message").textContent = customStatus
      ? `${customStatus.emoji && customStatus.emoji.name ? `${customStatus.emoji.name} ` : ""}${customStatus.state}`
      : config.profile.discordStatus;

    const spotify = presence.spotify;
    const spotifyPanel = document.getElementById("spotify-panel");
    const presencePanel = document.getElementById("discord-presence");
    if (spotify && spotify.song) {
      spotifyPanel.hidden = false;
      presencePanel.hidden = true;
      document.getElementById("spotify-art").src = spotify.album_art_url || "";
      document.getElementById("spotify-art").alt = spotify.album ? `Album art for ${spotify.album}` : "Spotify album art";
      document.getElementById("spotify-track").textContent = spotify.song;
      document.getElementById("spotify-artist").textContent = `${spotify.artist || "Unknown artist"}${spotify.album ? ` · ${spotify.album}` : ""}`;
      updateSpotifyProgress(spotify);
    } else {
      spotifyPanel.hidden = true;
      presencePanel.hidden = false;
      const activity = activities.find((item) => item.type !== 4);
      document.getElementById("presence-title").textContent = activity
        ? `${activity.name || "Active"}${activity.details ? ` · ${activity.details}` : ""}`
        : status === "offline" ? "Away from keyboard" : "Developer mode";
      document.getElementById("presence-detail").textContent = activity
        ? activity.state || "Sharing a live Discord activity."
        : status === "offline" ? "No active game or app is being shared." : "Online and building something new.";
    }
  }

  function updateSpotifyProgress(spotify) {
    const bar = document.getElementById("spotify-progress-bar");
    const timestamps = spotify.timestamps;
    if (!timestamps || !timestamps.start || !timestamps.end) {
      bar.style.width = "0%";
      return;
    }
    const length = timestamps.end - timestamps.start;
    const update = () => {
      bar.style.width = `${clamp((Date.now() - timestamps.start) / length * 100, 0, 100)}%`;
    };
    update();
    window.setInterval(update, 1000);
  }

  async function connectDiscord() {
    const userId = String(config.discordUserId || "").trim();
    if (!userId) {
      console.info("Discord presence is static. Add a Discord User ID to portfolio.json and join discord.gg/lanyard to enable live presence.");
      return;
    }
    if (!/^\d{17,20}$/.test(userId)) {
      console.info("Discord presence is static because discordUserId is not a valid Discord snowflake.");
      return;
    }

    try {
      const result = await fetchJson(`https://api.lanyard.rest/v1/users/${encodeURIComponent(userId)}`);
      if (!result.success || !result.data) throw new Error("Lanyard has no presence for this Discord user.");
      renderDiscordPresence(result.data);
    } catch (error) {
      console.info("Lanyard REST presence unavailable; keeping the static Discord card.", error);
    }

    if (!("WebSocket" in window)) return;
    try {
      const socket = new WebSocket("wss://api.lanyard.rest/socket");
      let heartbeat = 0;
      socket.addEventListener("message", (event) => {
        let packet;
        try {
          packet = JSON.parse(event.data);
        } catch (error) {
          console.info("Ignoring invalid Lanyard socket message.", error);
          return;
        }
        if (packet.op === 1 && packet.d && packet.d.heartbeat_interval) {
          window.clearInterval(heartbeat);
          heartbeat = window.setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ op: 3 }));
          }, packet.d.heartbeat_interval);
          socket.send(JSON.stringify({ op: 2, d: { subscribe_to_id: userId } }));
        } else if (packet.op === 0 && packet.d) {
          renderDiscordPresence(packet.d);
        }
      });
      socket.addEventListener("close", () => window.clearInterval(heartbeat), { once: true });
      socket.addEventListener("error", () => console.info("Lanyard socket disconnected; REST presence remains available."));
    } catch (error) {
      console.info("Lanyard WebSocket unavailable; keeping the latest REST presence.", error);
    }
  }

  async function copyDiscordHandle() {
    try {
      await navigator.clipboard.writeText(`@${config.discordHandle}`);
      showToast(`Copied @${config.discordHandle}`);
    } catch (error) {
      showToast("Copy failed — select the handle to copy it.");
      console.info("Clipboard access was unavailable.", error);
    }
  }

  function initReveals() {
    const elements = document.querySelectorAll(".reveal");
    if (reducedMotion || !("IntersectionObserver" in window)) {
      elements.forEach((element) => element.classList.add("is-visible"));
      return;
    }
    revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.14, rootMargin: "0px 0px -3% 0px" });
    elements.forEach((element) => revealObserver.observe(element));
  }

  function initScroll() {
    window.cancelAnimationFrame(animationFrame);
    updateScene();
    window.addEventListener("resize", () => {
      renderScene(0, performance.now() / 1000);
    }, { passive: true });
    document.querySelectorAll('a[href^="#"]').forEach((link) => {
      link.addEventListener("click", (event) => {
        const destination = document.querySelector(link.getAttribute("href"));
        if (!destination) return;
        event.preventDefault();
        destination.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
      });
    });
  }

  async function init() {
    activatePreloader();
    try {
      const data = await loadConfig();
      applyConfig(data);
    } catch (error) {
      console.error("Could not load portfolio.json. Check that the site is served from its repository root.", error);
      showToast("Portfolio data could not be loaded.");
      config = {
        githubUsername: "fszyszkv",
        discordHandle: "vesxx.ltc",
        discordUserId: "",
        availabilityStatus: "Open to Java / Web / Bot projects",
        profile: { bio: "Java backend, web and Discord bot developer building reliable software.", location: "", languages: ["Java", "TypeScript"], discordStatus: "Usually around building something." },
        projects: [],
        certificates: []
      };
    }

    setupWebGL();
    initScroll();
    initCursor();
    initReveals();
    document.getElementById("copy-discord").addEventListener("click", copyDiscordHandle);
    void preloadFrames();
    void Promise.all([loadGithubProfile(), connectDiscord()]);
  }

  init().catch((error) => {
    console.error("Portfolio initialization failed.", error);
    preloader.classList.add("is-hidden");
  });
})();
