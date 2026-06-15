import os
import sys
from dataclasses import dataclass
from typing import List, Optional

def greet(name: str) -> str:
    message = f"Hello, {name}!"
    print(message)
    return message

@dataclass
class Config:
    name: str
    value: int

    def display(self) -> None:
        os.path.basename(self.name)
        print(f"{self.name}: {self.value}")

    def _private_method(self) -> None:
        pass

def helper() -> Optional[str]:
    return None
