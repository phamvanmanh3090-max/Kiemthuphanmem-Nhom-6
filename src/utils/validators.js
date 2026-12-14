const { badRequest } = require('./errors');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^(0|\+84)[0-9]{8,10}$/;

function isValidEmail(email) {
  return typeof email === 'string' && EMAIL_REGEX.test(email.trim());
}

function isStrongPassword(password) {
  // BR-01: Minimum password strength: >= 6 chars, contains both letter and digit
  if (typeof password !== 'string') return false;
  if (password.length < 6) return false;
  return /[a-zA-Z]/.test(password) && /[0-9]/.test(password);
}

function isValidPhone(phone) {
  return typeof phone === 'string' && PHONE_REGEX.test(phone.replace(/\s+/g, ''));
}

function parsePositiveInt(val, fieldName) {
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) {
    throw badRequest(`${fieldName} phải là số nguyên dương`);
  }
  return num;
}

function parseNonNegativeInt(val, fieldName) {
  const num = Number(val);
  if (!Number.isInteger(num) || num < 0) {
    throw badRequest(`${fieldName} phải là số nguyên không âm`);
  }
  return num;
}

function slugify(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

module.exports = {
  isValidEmail,
  isStrongPassword,
  isValidPhone,
  parsePositiveInt,
  parseNonNegativeInt,
  slugify,
};
