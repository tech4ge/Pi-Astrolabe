use std::collections::HashMap;
use std::fs::read_to_string;

pub struct Store {
    items: Vec<String>,
}

impl Store {
    pub fn new() -> Self {
        let map = HashMap::new();
        Self { items: Vec::new() }
    }

    pub fn add(&mut self, item: String) {
        self.items.push(item);
    }

    fn private_helper(&self) -> bool {
        true
    }
}

enum Color {
    Red,
    Blue,
}

trait Drawable {
    fn draw(&self);
}

type Alias = String;

mod submodule {
    pub fn sub_fn() {}
}

pub fn process(data: &str) -> String {
    let content = read_to_string(data).unwrap();
    println!("{}", content);
    format!("done: {}", content)
}

macro_rules! my_macro {
    () => { 42 };
}
