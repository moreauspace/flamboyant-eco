import html2canvas from 'html2canvas';

const waitForImages = (doc: Document): Promise<void> => {
  const images = Array.from(doc.images || []);
  if (images.length === 0) return Promise.resolve();

  return Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          img.onload = () => resolve();
          img.onerror = () => resolve();
        })
    )
  ).then(() => undefined);
};

const sanitizeFilename = (name: string): string =>
  name.replace(/[<>:"/\\|?*]/g, '-').replace(/\s+/g, '-').slice(0, 120);

/** Print HTML via a hidden iframe (no popup / new tab) */
export async function printHtmlDocument(html: string): Promise<void> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('title', 'Print');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const iframeWindow = iframe.contentWindow;
  const iframeDoc = iframe.contentDocument || iframeWindow?.document;
  if (!iframeWindow || !iframeDoc) {
    document.body.removeChild(iframe);
    throw new Error('Tidak dapat membuka dokumen untuk dicetak');
  }

  iframeDoc.open();
  iframeDoc.write(html);
  iframeDoc.close();

  await waitForImages(iframeDoc);
  await new Promise((resolve) => setTimeout(resolve, 150));

  const cleanup = () => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  iframeWindow.addEventListener('afterprint', cleanup);
  // Fallback if afterprint is not fired (some browsers)
  window.setTimeout(cleanup, 60_000);

  iframeWindow.focus();
  iframeWindow.print();
}

export type ExportHtmlAsImageOptions = {
  /** When false, only open PNG preview — no automatic file download */
  download?: boolean;
};

/** Render HTML document as PNG; optionally download and/or preview */
export async function exportHtmlAsImage(
  html: string,
  filename: string,
  options: ExportHtmlAsImageOptions = {},
): Promise<void> {
  const { download = true } = options;
  const safeName = sanitizeFilename(filename);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = '900px';
  iframe.style.border = 'none';
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!iframeDoc) {
    document.body.removeChild(iframe);
    throw new Error('Tidak dapat membuat dokumen untuk ekspor gambar');
  }

  iframeDoc.open();
  iframeDoc.write(html);
  iframeDoc.close();

  await waitForImages(iframeDoc);
  await new Promise((resolve) => setTimeout(resolve, 100));

  const body = iframeDoc.body;
  const canvas = await html2canvas(body, {
    scale: 2,
    useCORS: true,
    allowTaint: true,
    backgroundColor: '#ffffff',
    logging: false,
    width: body.scrollWidth,
    height: body.scrollHeight,
    windowWidth: body.scrollWidth,
    windowHeight: body.scrollHeight,
  });

  document.body.removeChild(iframe);

  const dataUrl = canvas.toDataURL('image/png');

  if (download) {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${safeName}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  const previewWindow = window.open('', '_blank');
  if (previewWindow) {
    previewWindow.document.write(
      `<!DOCTYPE html><html><head><title>${safeName}</title></head>` +
        `<body style="margin:0;background:#f0f0f0;display:flex;flex-direction:column;align-items:center;padding:16px;gap:12px;font-family:sans-serif;">` +
        (download
          ? ''
          : `<p style="margin:0;color:#555;font-size:14px;">Klik kanan gambar lalu &quot;Simpan gambar sebagai…&quot; jika perlu menyimpan PNG.</p>`) +
        `<img src="${dataUrl}" alt="${safeName}" style="max-width:100%;height:auto;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,0.15);" />` +
        `</body></html>`
    );
    previewWindow.document.close();
  } else if (!download) {
    throw new Error('Popup diblokir. Izinkan popup untuk melihat nota PNG.');
  }
}
