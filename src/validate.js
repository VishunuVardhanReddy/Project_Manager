'use strict';

// Tiny dependency-free validation helpers. Each throws ValidationError on
// failure; routes catch it and return a 400 with the message.

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(value, field, { min = 1, max = 5000, required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ValidationError(`${field} is required`);
    return '';
  }
  if (typeof value !== 'string') throw new ValidationError(`${field} must be text`);
  const trimmed = value.trim();
  if (required && trimmed.length < min) {
    throw new ValidationError(`${field} must be at least ${min} character(s)`);
  }
  if (trimmed.length > max) {
    throw new ValidationError(`${field} must be at most ${max} characters`);
  }
  return trimmed;
}

function email(value) {
  const v = str(value, 'Email');
  if (!EMAIL_RE.test(v)) throw new ValidationError('Email is not valid');
  return v.toLowerCase();
}

function oneOf(value, field, allowed, { required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ValidationError(`${field} is required`);
    return undefined;
  }
  if (!allowed.includes(value)) {
    throw new ValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

function optionalDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new ValidationError(`${field} is not a valid date`);
  return value;
}

function intId(value, field) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new ValidationError(`${field} must be a valid id`);
  return n;
}

module.exports = { ValidationError, str, email, oneOf, optionalDate, intId };
