import axios from 'axios';

const base = (process.env.REACT_APP_BACKEND_URL || '') + '/api/manager';

export async function loadManagerChats(signal) {
  const resources = ['chats', 'conversations'];
  const groups = await Promise.all(resources.map(async resource => {
    const { data } = await axios.get(base + '/' + resource, { signal });
    return data.map(chat => ({ ...chat, resource }));
  }));
  return groups.flat().sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
}
