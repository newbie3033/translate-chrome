/* exported Qingyi */
// Runs in the extension pages and the content script's isolated world.
const Qingyi = (() => {
  const paths = {
    chart: 'M3 3v16a2 2 0 0 0 2 2h16M8 16v-5m5 5V4m5 12V8',
    mark: 'M8.2 4.5v2M3.6 6.8h9.5M11 7c-.8 4.6-3.5 7.6-7 9.1M5.8 9.6a10 10 0 0 0 4.9 5.2M11.6 19l4.2-10.6L20 19M13 16h5.5',
    settings: 'M10 3l.5-1h3L14 3l.6 1.7 2 .9 2-.8 2.1 2.1-.8 2 .9 2 1.7.6v3l-1.7.6-.9 2 .8 2-2.1 2.1-2-.8-2 .9-.6 1.7h-3l-.6-1.7-2-.9-2 .8-2.1-2.1.8-2-.9-2-1.7-.6v-3l1.7-.6.9-2-.8-2 2.1-2.1 2 .8 2-.9Z M15.8 13a3.8 3.8 0 1 1-7.6 0 3.8 3.8 0 0 1 7.6 0',
    close: 'M6 6l12 12M6 18 18 6',
    pin: 'm15 3 6 6m-1-1-5 5-1 5-8-8 5-1 5-5M3.5 20.5 10 14',
    copy: 'M9 10a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2zM15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h2',
    check: 'm5 12 4.5 4.5L19 7',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    diagonal: 'M5 19 19 5M7 5h12v12',
    down: 'm6 9 6 6 6-6',
    language: 'M2 5h12M8 2v3m3 0c-.6 6-4 10-9 12m2-9c1 3 3 6 6 7m1 6 5-12h1l5 12m-9-4h7',
    cursor: 'm4 3 16.8 7.1-7.5 2.1-2.1 7.6Z M14 14l6 6',
    bolt: 'M14 2 4.5 14h6.8L10 22l9.5-12h-7z',
    sliders: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m-6 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    server: 'M2 5q0-2 2-2h16q2 0 2 2v3q0 2-2 2H4q-2 0-2-2zM2 16q0-2 2-2h16q2 0 2 2v3q0 2-2 2H4q-2 0-2-2zM6 6.5h.4M6 17.5h.4',
    shield: 'M12 2 3.5 5.5v6q0 6.7 8.5 10.5 8.5-3.8 8.5-10.5v-6zM8 12l2.5 2.5 5-5',
    retry: 'M4 9a8.5 8.5 0 1 1 .5 7M4 4v6h6',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    hidden: 'M3 3l18 18M9 5.5A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 4M6 6.5C3.5 8.7 2 12 2 12s3.5 7 10 7a10 10 0 0 0 5-1.4M10 10a3 3 0 0 0 4 4',
  };
  function icon(name, size = 18) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.setAttribute('viewBox', name === 'settings' ? '0 1 24 24' : '0 0 24 24');
    for (const [key, value] of Object.entries({
      width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    })) svg.setAttribute(key, value);
    svg.append(path);
    return svg;
  }

  async function send(message) {
    if (!chrome.runtime?.id) throw new Error('扩展已更新，请刷新网页。');
    const response = await chrome.runtime.sendMessage(message).catch(() => null);
    if (!response) throw new Error('扩展暂时无响应，请刷新网页后重试。');
    if (response.error) throw new Error(response.error);
    return response;
  }

  // Chrome's on-device Translator is available in a document, not the worker.
  async function getResult(result, original, onStatus) {
    if (result.text) return result;
    if (!globalThis.Translator) throw new Error('此页面无法使用本地翻译，请使用新版 Chrome 并打开 HTTPS 网页。');
    const normalize = code => ({ 'zh-CN': 'zh', 'zh-TW': 'zh-Hant' })[code] || code;
    const pair = { sourceLanguage: normalize(result.sourceLanguage), targetLanguage: normalize(result.target) };
    if (pair.sourceLanguage === pair.targetLanguage) return { ...result, text: original };
    let translator;
    try {
      const state = await Translator.availability(pair);
      if (state === 'unavailable') throw new Error();
      if (state !== 'available') onStatus('正在准备本地语言包…');
      translator = await Translator.create({
        ...pair,
        monitor(monitor) {
          monitor.addEventListener('downloadprogress', e => onStatus('正在下载语言包 ' + Math.round(e.loaded * 100) + '%'));
        },
      });
      onStatus('正在本地翻译…');
      return { ...result, text: await translator.translate(original) };
    } catch (error) {
      if (error.name === 'NotAllowedError') throw new Error('请点击重试以允许下载 Chrome 语言包。', { cause: error });
      throw new Error('Chrome 暂时无法使用此语言对，请检查语言包下载或切换翻译源。', { cause: error });
    } finally {
      translator?.destroy();
    }
  }

  async function copy(button, text) {
    try {
      await navigator.clipboard.writeText(text);
      button.replaceChildren(icon('check', 16));
      button.title = '已复制';
    } catch {
      button.textContent = '请手动复制';
    }
    setTimeout(() => {
      button.replaceChildren(icon('copy', 16));
      button.title = '复制译文';
    }, 1600);
  }
  return { icon, send, getResult, copy };
})();
