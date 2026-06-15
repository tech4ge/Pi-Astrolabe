import { it, expect } from 'vitest';
import { getData } from './data.js';

export function run() {
  return getData();
}

export { getData as fetchData } from './data.js';
