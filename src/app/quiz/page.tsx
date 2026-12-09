import type { Metadata } from "next";
import { QuizLoader } from "./QuizLoader";

export const metadata: Metadata = { title: "Quiz" };

// The analysis runs inside this page's Server Action and can take a while.
export const maxDuration = 300;

export default function QuizPage() {
  return <QuizLoader />;
}
