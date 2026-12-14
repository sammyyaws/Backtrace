import * as Yup from "yup";
import type { PasswordRule } from "@/components/forms/PasswordField";

/**
 * Validation for the login and registration forms (Yup, used by Formik).
 * The backend validates again; these rules exist so people see problems before submitting.
 * Keep PASSWORD_RULES in step with the Django password validators.
 */
export const PASSWORD_MIN = 8;

export const PASSWORD_RULES: PasswordRule[] = [
  { label: `At least ${PASSWORD_MIN} characters`, test: (v) => v.length >= PASSWORD_MIN },
  { label: "A letter and a number", test: (v) => /[A-Za-z]/.test(v) && /\d/.test(v) },
];

const email = Yup.string().trim().email("Enter a valid email address, like name@example.com").max(254, "That email address is too long").required("Enter your email address");

export const loginSchema = Yup.object({
  email,
  password: Yup.string().required("Enter your password"),
  remember: Yup.boolean().default(true),
});
export type LoginValues = Yup.InferType<typeof loginSchema>;
export const loginInitial: LoginValues = { email: "", password: "", remember: true };

export const registerSchema = Yup.object({
  name: Yup.string().trim().min(2, "Your name needs at least 2 characters").max(50, "Keep your name under 50 characters").required("Enter your name"),
  email,
  password: Yup.string()
    .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`)
    .matches(/[A-Za-z]/, "Include at least one letter")
    .matches(/\d/, "Include at least one number")
    .max(128, "Keep your password under 128 characters")
    .required("Create a password"),
  confirmPassword: Yup.string()
    .oneOf([Yup.ref("password")], "The passwords don't match")
    .required("Enter your password again"),
  acceptTerms: Yup.boolean().oneOf([true], "Accept the terms and risk disclaimer to create an account").required(),
});
export type RegisterValues = Yup.InferType<typeof registerSchema>;
export const registerInitial: RegisterValues = { name: "", email: "", password: "", confirmPassword: "", acceptTerms: false };
