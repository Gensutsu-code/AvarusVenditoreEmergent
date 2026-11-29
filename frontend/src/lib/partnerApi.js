import { nativeSiteFetch } from './siteNetwork';

const ROOT = '/api/partner/';
const rub = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' }).format(value);

export async function partnerRequest(resource, { method = 'GET', body, signal } = {}) {
  if (!resource || resource.startsWith('/') || resource.includes('..')) throw new Error('Некорректный раздел кабинета');
  const response = await nativeSiteFetch(ROOT + resource, {
    method, credentials: 'same-origin', cache: 'no-store', signal,
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const contentType = response.headers.get('Content-Type') || '';
  const data = contentType.includes('json') ? await response.json() : null;
  if (!response.ok || (response.status !== 204 && data === null)) {
    const detail = typeof data?.detail === 'string' ? data.detail : data?.error?.message || data?.message;
    const err = new Error(detail || (response.status === 401 || response.status === 403 ? 'Требуется вход в кабинет.' : 'Не удалось получить данные. Повторите попытку.'));
    err.status = response.status;
    throw err;
  }
  return data;
}

export async function downloadPartnerInvoice(orderId) {
  const invoice = await partnerRequest('orders/' + encodeURIComponent(orderId) + '/invoice');
  if (!Array.isArray(invoice.items) || !invoice.items.length || !Number.isFinite(invoice.total)) throw new Error('Накладная пока недоступна.');
  const { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, WidthType } = await import('docx');
  const number = String(invoice.order_number || orderId);
  const date = invoice.created_at && new Date(invoice.created_at).toLocaleDateString('ru-RU');
  const cell = (value, bold = false) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: String(value ?? ''), bold })] })] });
  const header = new TableRow({ children: ['Наименование', 'Артикул', 'Кол-во', 'Цена', 'Сумма'].map(label => cell(label, true)) });
  const rows = invoice.items.map(item => new TableRow({ children: [item.name, item.article, item.quantity, rub(item.price), rub(item.total)].map(value => cell(value)) }));
  const delivery = invoice.delivery_cost || 0;
  const goodsTotal = invoice.goods_total ?? (invoice.total - delivery);
  const document = new Document({ sections: [{ children: [
    new Paragraph({ text: 'Накладная № ' + number + (date ? ' от ' + date : ''), heading: 'Heading1' }),
    new Paragraph({ text: 'Покупатель: ' + (invoice.client?.name || '—'), spacing: { after: 240 } }),
    new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [header, ...rows] }),
    new Paragraph({ spacing: { before: 180 }, text: 'Сумма товаров: ' + rub(goodsTotal) }),
    ...((delivery > 0 || (invoice.delivery_method && invoice.delivery_method !== 'pickup')) ? [new Paragraph({ text: 'Доставка: ' + rub(delivery) })] : []),
    new Paragraph({ spacing: { before: 240 }, children: [new TextRun({ text: 'Итого: ' + rub(invoice.total), bold: true })] }),
  ] }] });
  const blob = await Packer.toBlob(document);
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = 'Накладная-' + number.replace(/[^\wа-яА-ЯёЁ.-]/g, '_') + '.docx';
  window.document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
