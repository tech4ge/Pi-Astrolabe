import { readFileSync } from "fs";

function helper(): void {}

export class Container {
  private items: string[] = [];

  constructor(initial: string) {
    this.items.push(initial);
  }

  protected onItem(item: string): void {}

  add(item: string): void {
    this.items.push(item);
  }
}
