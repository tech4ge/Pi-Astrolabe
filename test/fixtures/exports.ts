export function parseInput(text: string): string {
  return text.trim();
}

export { readFileSync } from 'node:fs';

export default class Handler {
  process(item: unknown): unknown {
    return item;
  }
}
