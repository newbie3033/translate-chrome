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
    .brand,.trigger { border-radius:6px; width:23px; height:23px; color:white; background:linear-gradient(135deg,#16b9a0,#047565) }
    .trigger { border-radius:11px; width:34px; height:34px; border:1.5px solid #fff; box-shadow:0 2px 5px #053f3721,0 5px 14px #19504630 }
    .trigger:hover { background:#077d6b; color:#fff; transform:scale(1.06) }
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
    @media (prefers-reduced-motion:reduce) { .loading::before {animation:none} }
  `;

  let host, root, observer, anchor, pinned = false;
  let timer, generation = 0;
  const inside = e => host && e.composedPath().includes(host);

  function close() {
    generation++;
    clearTimeout(timer);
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
    node.append(icon(name, size));
    node.addEventListener('click', action);
    return node;
  }

  function showPanel(text, prefs) {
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

  async function selection(point) {
    const selected = window.getSelection();
    if (!selected?.rangeCount || selected.isCollapsed || !chrome.runtime?.id) return;
    const editable = node => {
      const element = node?.nodeType === 1 ? node : node?.parentElement;
      return element?.isContentEditable || element?.closest('input,textarea,select,[role="textbox"]');
    };
    if ([selected.anchorNode, selected.focusNode, document.activeElement].some(editable)) return;
    const text = selected.toString().trim();
    if (!text) return;
    const range = selected.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight) return;
    if (point && (point.x < rect.left - 40 || point.x > rect.right + 40 ||
      point.y < rect.top - 40 || point.y > rect.bottom + 40)) return;

    const id = generation;
    let prefs;
    try { prefs = await send({ type: 'prefs' }); } catch { return; }
    if (!prefs.enabled || generation !== id || window.getSelection()?.toString().trim() !== text) return;
    const rects = range.getClientRects();
    const line = point ? Array.from(rects).find(r => point.y >= r.top && point.y <= r.bottom) : rects[rects.length - 1];
    anchor = { x: point?.x ?? (line || rect).right, top: (line || rect).top, bottom: (line || rect).bottom };
    if (prefs.mode === 'auto') return showPanel(text, prefs);
    const trigger = button('mark', '翻译选中文字 · ' + prefs.provider, () => showPanel(text, prefs), 26);
    trigger.className = 'trigger';
    trigger.addEventListener('mousedown', e => e.preventDefault());
    mount(trigger);
  }

  document.addEventListener('pointerdown', event => {
    if (event.isTrusted && !pinned && !inside(event)) close();
  }, true);
  document.addEventListener('pointerup', event => {
    if (!event.isTrusted || event.button !== 0 || pinned || inside(event)) return;
    close();
    timer = setTimeout(() => selection({ x: event.clientX, y: event.clientY }), 130);
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
  }, true);
  document.addEventListener('keyup', event => {
    if (!event.isTrusted || pinned || inside(event)) return;
    if (event.shiftKey && /^(Arrow|Home|End|Page)/.test(event.key)) {
      close();
      timer = setTimeout(() => selection(null), 240);
    }
  }, true);
  window.addEventListener('resize', position);
  window.addEventListener('scroll', event => {
    if (!pinned && !inside(event)) close();
  }, true);
  window.addEventListener('pagehide', close);
})();
