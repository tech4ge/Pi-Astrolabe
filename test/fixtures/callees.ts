import { readFileSync } from 'fs';

export function processFile(path: string): void {
  const content = readFileSync(path, 'utf-8');
  const data = JSON.parse(content);
  handleData(data);
}

function handleData(data: unknown): void {
  console.log(data);
}

export class Store {
  private items: string[] = [];

  add(item: string): void {
    this.items.push(item);
  }
}
