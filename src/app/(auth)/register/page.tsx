import type { Metadata } from "next";
import AuthCard from "@/components/auth/AuthCard";
import RegisterForm from "@/components/auth/RegisterForm";

export const metadata: Metadata = { title: "Create an account", description: "Create a free SaysTicks account.", alternates: { canonical: "/register" } };

export default function RegisterPage() {
  return (
    <AuthCard title="Create your account" description="Free, with every tool included." footer={{ text: "Already have an account?", linkLabel: "Log in", href: "/login" }}>
      <RegisterForm />
    </AuthCard>
  );
}
