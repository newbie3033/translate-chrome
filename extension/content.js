(() => {
  const { icon, send, getResult, copy } = Qingyi;
  const css = `
    :host { color-scheme:light }
    * { box-sizing:border-box }
    .panel,button,select { font: 14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif; letter-spacing:normal }
    button,select { cursor:pointer; border:0; margin:0; color:inherit; background:none; padding:0 }
    button,.brand { display:inline-flex; align-items:center; justify-content:center; flex-shrink:0 }
    button { height:28px; min-width:28px; border-radius:7px; color:#617571; font-size:12px; transition:background .15s }
    button:hover,button[aria-pressed=true],select:hover { background:#e2f5ef; color:#027d68 }
    button:focus-visible,select:focus-visible { outline:2px solid #139c84; outline-offset:1px }
    .brand { border-radius:6px; width:23px; height:23px; color:white; background:linear-gradient(135deg,#16b9a0,#047565) }
    button.trigger { display:flex; position:relative; min-width:0; width:12px; height:12px; border-radius:50%;
      background:transparent; box-shadow:0 0 0 1px #fffffff2,0 1px 5px #175c8752; transition:box-shadow .16s }
    .trigger::before { content:""; position:absolute; inset:0; border-radius:inherit;
      background:radial-gradient(circle at 28% 25%,#a0fff0,transparent 38%),
        linear-gradient(135deg,#09dfa7 12%,#00acd9 48%,#7652ff 88%);
      animation:spin 3s linear infinite,glow 2.4s ease-in-out infinite alternate }
    .trigger::after { content:""; position:absolute; inset:-6px }
    .trigger:hover { box-shadow:0 0 0 1px white,0 0 0 4px #12bcbd38,0 1px 7px #175c8752 }
    @keyframes glow { from {box-shadow:0 0 3px #10d5b83d} to {box-shadow:0 0 8px 2px #5484fc75} }
    .panel { width:min(344px,calc(100vw - 20px)); max-height:calc(100vh - 20px); overflow:auto; padding:11px 14px 9px;
      background:#fff; color:#19332d; border:1px solid #dfe9e5; border-radius:16px; box-shadow:0 6px 30px #123c3021, 0 2px 5px #123c300a }
    header,footer { display:flex; align-items:center; gap:3px; user-select:none }
    strong { font-size:14px; font-weight:650; margin:0 6px 0 4px; white-space:nowrap }
    select { color:#167b6c; font-size:12px; max-width:106px; background:#eff8f4; border-radius:6px; padding:3px 2px 3px 5px }
    output { display:block; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.7; font-size:16px;
      user-select:text; margin:13px 2px 15px; max-height:min(310px,50vh); overflow:auto; overscroll-behavior:contain }
    output.loading,output.error { font-size:14px; color:#55726d }
    output.error { color:#ad5128 }
    .grow { flex:1 }
    footer { border-top:1px solid #e9eeeb; padding-top:7px; color:#758581; font-size:12px }
    footer span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
    .meter:not(:empty) { color:#607872; font-size:12px; margin:-6px 2px 11px }
    .retry { color:#007763; gap:4px; padding:0 6px }
    .loading::before { content:""; display:inline-block; width:11px; height:11px; margin-right:8px; border:2px solid #b5e4da;
      border-top-color:#098974; border-radius:100%; vertical-align:-2px; animation:spin .85s linear infinite }
    @keyframes spin { to {transform:rotate(360deg)} }
    @media (prefers-reduced-motion:reduce) { .trigger::before,.loading::before {animation:none} }
  `;

  let host, root, observer, anchor, pinned = false;
  let gesture, timer, frame, generation = 0;
  const inside = e => host && e.composedPath().includes(host);

  function close() {
    gesture = null;
    unmount();
  }

  function unmount() {
    generation++;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    observer?.disconnect();
    host?.remove();
    host = root = anchor = null;
    pinned = false;
  }

  function position() {
    if (!host) return;
    const { width, height } = host.getBoundingClientRect();
    const left = Math.max(10, Math.min(anchor.x, innerWidth - width - 10));
    let top = anchor.bottom + 8;
    if (top + height > innerHeight - 10) top = anchor.top - height - 8;
    top = Math.max(10, Math.min(top, innerHeight - height - 10));
    host.style.setProperty('left', left + 'px', 'important');
    host.style.setProperty('top', top + 'px', 'important');
  }

  function mount(node) {
    const style = document.createElement('style');
    style.textContent = css;
    if (!host) {
      host = document.createElement('div');
      host.setAttribute('translate', 'no');
      host.style.cssText = 'all:initial!important;position:fixed!important;display:block!important;z-index:2147483647!important;direction:ltr!important;width:max-content!important;height:max-content!important;';
      root = host.attachShadow({ mode: 'closed' });
      for (const event of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'keydown']) {
        root.addEventListener(event, e => e.stopPropagation());
      }
      document.documentElement.append(host);
      observer = new ResizeObserver(position);
      observer.observe(host);
    }
    root.replaceChildren(style, node);
    position();
  }

  function button(name, label, action, size = 16) {
    const node = document.createElement('button');
    node.type = 'button';
    node.title = label;
    node.setAttribute('aria-label', label);
    if (name) node.append(icon(name, size));
    node.addEventListener('click', action);
    return node;
  }

  function showPanel(text, prefs) {
    gesture = null;
    cancelAnimationFrame(frame);
    const panel = document.createElement('div');
    panel.className = 'panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '轻译');
    const header = document.createElement('header');
    const brand = document.createElement('span');
    brand.className = 'brand';
    brand.append(icon('mark', 20));
    const name = document.createElement('strong');
    name.textContent = '轻译';
    const target = document.createElement('select');
    target.setAttribute('aria-label', '目标语言');
    for (const [key, value] of Object.entries(prefs.languages)) target.add(new Option(value, key));
    target.value = prefs.target;
    target.addEventListener('change', run);
    const space = document.createElement('span');
    space.className = 'grow';
    const pin = button('pin', '固定悬浮窗', () => {
      pinned = !pinned;
      pin.setAttribute('aria-pressed', pinned);
      pin.title = pinned ? '取消固定' : '固定悬浮窗';
    });
    header.append(brand, name, target, space, pin, button('close', '关闭 (Esc)', close, 18));

    const output = document.createElement('output');
    output.setAttribute('aria-live', 'polite');
    const footer = document.createElement('footer');
    const meter = document.createElement('div');
    meter.className = 'meter';
    const provider = document.createElement('span');
    provider.className = 'grow';
    const settings = button('settings', '翻译设置', () => send({ type: 'options' }));
    panel.append(header, output, meter, footer);
    mount(panel);

    async function run() {
      const id = ++generation;
      const status = message => {
        if (id === generation) output.textContent = message;
      };
      output.dir = 'ltr';
      output.className = 'loading';
      status('正在翻译…');
      meter.textContent = '';
      provider.textContent = prefs.provider;
      footer.replaceChildren(provider, settings);
      try {
        if (text.length > 5000) throw new Error('选中文字过长，请缩短至 5000 个字符以内。');
        const result = await send({ type: 'translate', text, target: target.value, source: prefs.source });
        if (generation !== id) return;
        const done = await getResult(result, text, status);
        if (generation !== id) return;
        output.className = '';
        output.dir = 'auto';
        output.textContent = done.text;
        meter.textContent = done.meter || '';
        provider.textContent = prefs.provider + '  ·  ' + prefs.languages[done.target];
        const copyButton = button('copy', '复制译文', () => copy(copyButton, done.text));
        footer.append(copyButton);
      } catch (error) {
        if (generation !== id) return;
        output.className = 'error';
        output.textContent = error.message;
        const retry = button('retry', '重试', run, 14);
        retry.className = 'retry';
        retry.append('重试');
        footer.append(retry);
      }
    }
    run();
  }

  function editable(node) {
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    return element?.isContentEditable || element?.closest('input,textarea,select,[role="textbox"]');
  }

  function selectedText() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return '';
    if ([selection.anchorNode, selection.focusNode, document.activeElement].some(editable)) return '';
    return selection.toString().trim();
  }

  // The release point can be far beyond the last glyph. Follow the selected
  // text's focus end, including reverse drags and selections across lines.
  function selectionAnchor() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const backward = selection.focusNode === range.startContainer && selection.focusOffset === range.startOffset;
    const visible = rect => rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight &&
      rect.right >= 0 && rect.left <= innerWidth;
    const end = range.cloneRange();
    end.collapse(backward);
    let line = end.getBoundingClientRect();
    if (!visible(line)) {
      // Element boundaries can have no caret rectangle. Use the nearest visible line.
      const rects = range.getClientRects();
      for (let i = 0; i < rects.length; i++) {
        line = rects[backward ? i : rects.length - 1 - i];
        if (line.width && visible(line)) break;
      }
      if (!visible(line)) return null;
    }
    return { x: backward ? line.left : line.right, top: line.top, bottom: line.bottom };
  }

  function displaySelection(text, prefs) {
    if (selectedText() !== text) return;
    anchor = selectionAnchor();
    if (!anchor) return;
    if (prefs.mode === 'auto') return showPanel(text, prefs);
    gesture.text = text;
    const trigger = button(null, '翻译选中文字 · ' + prefs.provider, () => showPanel(text, prefs));
    trigger.className = 'trigger';
    trigger.addEventListener('mousedown', e => e.preventDefault());
    mount(trigger);
  }

  function checkSelection(delay) {
    clearTimeout(timer);
    const id = ++generation;
    const job = gesture;
    timer = setTimeout(async () => {
      const text = selectedText();
      if (!text || !chrome.runtime?.id) return;
      let prefs;
      try {
        job.prefs ??= send({ type: 'prefs' });
        prefs = await job.prefs;
      } catch { return; }
      if (generation !== id || !prefs.enabled) return;
      if (prefs.mode === 'auto') {
        // Keep the original debounce for paid requests. Late page-driven
        // selection changes may show a button, but cannot start a request.
        if (job.late) return;
        timer = setTimeout(() => displaySelection(text, prefs), Math.max(0, job.autoAt - performance.now()));
      } else {
        displaySelection(text, prefs);
      }
    }, delay);
  }

  function startSelection(keyboard) {
    close();
    const now = performance.now();
    gesture = { autoAt: now + (keyboard ? 240 : 130), expires: now + 650 };
    checkSelection(keyboard ? 70 : 24);
  }

  function reposition() {
    if (!host) return;
    if (gesture) {
      anchor = selectionAnchor();
      if (!anchor) return close();
    }
    position();
  }

  // Capture before page handlers stop propagation. The second release event
  // replaces the pending check, so a normal mouse gesture is handled once.
  window.addEventListener('pointerdown', event => {
    if (event.isTrusted && !pinned && !inside(event)) close();
  }, true);
  function release(event) {
    if (!event.isTrusted || event.button !== 0 || pinned || inside(event)) return;
    if (editable(event.composedPath()[0])) return;
    startSelection(false);
  }
  window.addEventListener('pointerup', release, true);
  window.addEventListener('mouseup', release, true);

  document.addEventListener('selectionchange', () => {
    if (!gesture) return;
    const now = performance.now();
    if (host) {
      if (selectedText() === gesture.text) return reposition();
      // Some readers adjust the range a second time after mouseup.
      if (now > gesture.expires) return close();
      unmount();
    }
    if (now > gesture.expires) return;
    gesture.late = now > gesture.autoAt;
    checkSelection(24);
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
  }, true);
  window.addEventListener('keyup', event => {
    if (!event.isTrusted || pinned || inside(event)) return;
    if (event.shiftKey && /^(Arrow|Home|End|Page)/.test(event.key)) startSelection(true);
  }, true);
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', event => {
    if (!host || pinned || inside(event)) return;
    if (!gesture) return close();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(reposition);
  }, true);
  window.addEventListener('pagehide', close);
})();
