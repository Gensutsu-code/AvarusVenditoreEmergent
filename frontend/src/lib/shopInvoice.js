import axios from 'axios';

const API = `${process.env.REACT_APP_BACKEND_URL || ''}/api`;

export async function downloadShopInvoice(orderId) {
  const { data } = await axios.get(`${API}/orders/${encodeURIComponent(orderId)}/invoice/docx`, {
    responseType: 'blob',
  });
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.download = `Накладная ${orderId}.docx`;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
