import { highlightCode } from "./highlighting";
import "microlighter/themes/github.css";
import { defineApp, signal } from "hayloft";

defineApp("counter", () => {
  const count = signal(0);

  return {
    count,
    decrement() {
      count.value--;
    },
    increment() {
      count.value++;
    },
  };
});

void highlightCode();
