const fetchApi = window.fetch.bind(window);
const backend = (process.env.REACT_APP_BACKEND_URL || '').replace(/\/$/, '');

export function nativeSiteFetch(path, options = {}) {
  if (typeof path === 'string' && path.startsWith('/api/')) {
    return fetchApi(backend + path, { ...options, credentials: 'include' });
  }
  return fetchApi(path, options);
}

export async function siteRequest(path, method = 'GET', body) {
  try {
    const options = { method: method.toUpperCase(), cache: 'no-store' };
    if (body !== undefined) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    const response = await nativeSiteFetch(path, options);
    return { status: response.status, data: await response.json() };
  } catch {
    return { status: 503, data: { detail: 'Не удалось связаться с сервером. Повторите попытку.' } };
  }
}
