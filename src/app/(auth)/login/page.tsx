import type { Metadata } from "next";
import AuthCard from "@/components/auth/AuthCard";
import LoginForm from "@/components/auth/LoginForm";

export const metadata: Metadata = { title: "Log in", description: "Log in to your Backtrace workspace.", alternates: { canonical: "/login" } };

export default function LoginPage() {
  return (
    <AuthCard title="Welcome back" description="Log in to pick up your workspace." footer={{ text: "New to Backtrace?", linkLabel: "Create an account", href: "/register" }}>
      <LoginForm />
    </AuthCard>
  );
}
