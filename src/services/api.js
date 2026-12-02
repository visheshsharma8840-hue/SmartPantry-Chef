import defaultFoods from '../data/defaultFoods.json';
import defaultDishes from '../data/defaultDishes.json';
import defaultExercises from '../data/defaultExercises.json';
import { apiRequest } from '../api/client';

// --- PUBLIC CATALOG ENDPOINTS (SAFE STATIC FALLBACKS IF OFFLINE) ---

export function fetchBackendHealth() {
  return apiRequest('/health', { skipAuth: true });
}

export async function fetchFoods(category = null) {
  try {
    const path = category ? `/foods?category=${encodeURIComponent(category)}` : '/foods';
    const data = await apiRequest(path, { skipAuth: true });
    if (Array.isArray(data) && data.length > 0) return data;
    return defaultFoods;
  } catch (err) {
    console.warn('Using bundled foods catalog:', err.message);
    return category ? defaultFoods.filter((f) => f.category === category) : defaultFoods;
  }
}

export async function fetchDishes(slot = null, dietType = null) {
  try {
    const params = new URLSearchParams();
    if (slot) params.append('slot', slot);
    if (dietType) params.append('diet_type', dietType);
    const qs = params.toString();
    return await apiRequest(`/dishes${qs ? `?${qs}` : ''}`, { skipAuth: true });
  } catch (err) {
    let filtered = defaultDishes;
    if (slot) filtered = filtered.filter((d) => d.slot === slot);
    if (dietType) filtered = filtered.filter((d) => d.diet_type === dietType);
    return filtered;
  }
}

export async function fetchExercises(environment = null) {
  try {
    const path = environment ? `/exercises?environment=${encodeURIComponent(environment)}` : '/exercises';
    return await apiRequest(path, { skipAuth: true });
  } catch (err) {
    return environment
      ? defaultExercises.filter((ex) => ex.environment === environment)
      : defaultExercises;
  }
}

// --- AUTHENTICATION & BREVO OTP ENDPOINTS ---

export function registerAccount(payload) {
  return apiRequest('/auth/register', { method: 'POST', body: payload, skipAuth: true });
}

export function verifyEmailOtp(payload) {
  return apiRequest('/auth/verify-email', { method: 'POST', body: payload, skipAuth: true });
}

export function resendEmailOtp(payload) {
  return apiRequest('/auth/resend-otp', { method: 'POST', body: payload, skipAuth: true });
}

export function loginAccount(payload) {
  return apiRequest('/auth/login', { method: 'POST', body: payload, skipAuth: true });
}

export function logoutAccount(refreshToken) {
  return apiRequest('/auth/logout', {
    method: 'POST',
    body: { refresh_token: refreshToken || null },
    skipAuth: true,
  });
}

export function logoutAllSessions() {
  return apiRequest('/auth/logout-all', { method: 'POST' });
}

export function fetchActiveSessions() {
  return apiRequest('/auth/sessions');
}

export function forgotPasswordRequest(payload) {
  return apiRequest('/auth/forgot-password', { method: 'POST', body: payload, skipAuth: true });
}

export function resetPasswordConfirm(payload) {
  return apiRequest('/auth/reset-password', { method: 'POST', body: payload, skipAuth: true });
}

export function fetchCurrentUser() {
  return apiRequest('/auth/me');
}

// --- STRICTLY ISOLATED PRIVATE USER ENDPOINTS (JWT REQUIRED) ---

export function predictBodyComp(payload) {
  return apiRequest('/predict/body-comp', { method: 'POST', body: payload });
}

export function fetchProfile() {
  return apiRequest('/profile');
}

export function saveProfile(profile) {
  return apiRequest('/profile', { method: 'POST', body: profile });
}

export function fetchPantry() {
  return apiRequest('/pantry');
}

export function savePantry(items) {
  return apiRequest('/pantry', { method: 'POST', body: { items } });
}

export function loadStudentPreset() {
  return apiRequest('/pantry/preset-student', { method: 'POST' });
}

export function fetchSavedPlan() {
  return apiRequest('/plan/current');
}

export function generateFullPlan(payload) {
  return apiRequest('/plan/generate', { method: 'POST', body: payload });
}

export function upgradeBudget(payload) {
  return apiRequest('/plan/upgrade-budget', { method: 'POST', body: payload });
}

export function swapDish(payload) {
  return apiRequest('/plan/swap-dish', { method: 'POST', body: payload });
}

export function fetchWorkoutProgress() {
  return apiRequest('/workouts/progress');
}

export function saveWorkoutProgress(exerciseKey, completed) {
  return apiRequest('/workouts/progress', {
    method: 'POST',
    body: { exercise_key: exerciseKey, completed },
  });
}

export function logWeight(payload) {
  return apiRequest('/weight-log', { method: 'POST', body: payload });
}

export function fetchWeightLogs() {
  return apiRequest('/weight-logs');
}

export function deleteWeightLog(id) {
  return apiRequest(`/checkin/${id}`, { method: 'DELETE' });
}

export function fetchPriceStatus() {
  return apiRequest('/prices/status');
}

export function triggerPriceSync(syncSecret = '') {
  const headers = {};
  if (syncSecret) headers['X-Sync-Secret'] = syncSecret;
  return apiRequest('/prices/sync', { method: 'POST', headers });
}

export function setPriceOverride(foodId, customPrice) {
  return apiRequest(`/prices/override/${encodeURIComponent(foodId)}`, {
    method: 'PUT',
    body: { custom_price: parseFloat(customPrice) },
  });
}

export function deletePriceOverride(foodId) {
  return apiRequest(`/prices/override/${encodeURIComponent(foodId)}`, {
    method: 'DELETE',
  });
}
