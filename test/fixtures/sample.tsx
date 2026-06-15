import React from 'react';

export function App() {
  return <div>Hello</div>;
}

export function useCounter(initial: number) {
  return [initial, () => {}];
}

export class Store {
  private state: Map<string, unknown> = new Map();

  getState(key: string): unknown {
    return this.state.get(key);
  }
}
