import axios from 'axios';

const API = (process.env.REACT_APP_BACKEND_URL || '') + '/api';
let current = {};
let generation = 0;

export function clearWorkspaceSettings() {
  generation += 1;
  current = {};
}

export async function loadWorkspaceSettings() {
  const started = ++generation;
  const response = await axios.get(API + '/workspace/preferences');
  if (generation === started) current = response.data;
}

export function rawWorkspaceSettings(area) {
  return current[area] || {};
}

export async function saveWorkspaceSettings(area, value, expected) {
  const response = await axios.put(API + '/admin/workspace/preferences/' + area, {value, expected});
  current = {...current, [area]: response.data};
  return response.data;
}
