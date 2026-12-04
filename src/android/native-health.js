import { registerPlugin } from '@capacitor/core';

const HealthConnect = registerPlugin('HealthConnect');
const OllamaCloud = registerPlugin('OllamaCloud');

async function call(method, args = {}) {
  const plugin = HealthConnect;
  if (typeof plugin?.[method] !== 'function') throw new Error('Health-Connect-Plugin ist auf diesem Gerät nicht verfügbar.');
  return plugin[method](args);
}

export const health = {
  status: () => call('status'),
  permissions: () => call('permissions'),
  requestPermission: (type) => call('requestPermission', { type }),
  readSteps: (date) => call('readSteps', { date }),
  readActiveCalories: (date) => call('readActiveCalories', { date }),
  readWeight: (date) => call('readWeight', { date }),
  readWorkouts: (date) => call('readWorkouts', { date }),
  writeWeight: (date, kg, { measured_at, version } = {}) => call('writeWeight', { date, kg, measured_at, version }),
};

async function ollamaCall(method, args = {}) {
  if (typeof OllamaCloud?.[method] !== 'function') throw new Error('KI-Plugin ist auf diesem Gerät nicht verfügbar.');
  return OllamaCloud[method](args);
}

export const ollama = {
  hasKey: () => ollamaCall('hasKey'),
  promptKey: () => ollamaCall('promptKey'),
  clearKey: () => ollamaCall('clearKey'),
  chat: (messages, model) => ollamaCall('chat', { messages, model }),
};
