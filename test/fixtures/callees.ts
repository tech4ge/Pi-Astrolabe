import { readFileSync } from 'fs';

export function processFile(path: string): void {
  const content = readFileSync(path, 'utf-8');
  const data = JSON.parse(content);
  handleData(data);
}

function handleData(data: unknown): void {
  const map = new Map();
  console.log(data);
}

export class Store {
  private items: string[] = [];
  private registry: Map<string, number> = new Map();

  add(item: string): void {
    this.items.push(item);
  }
}
