"use client";

import { Form, Formik } from "formik";
import { CheckboxField, FormAlert, PasswordField, SubmitButton, TextField } from "@/components/forms";
import { login } from "@/lib/auth/api";
import { loginInitial, loginSchema, type LoginValues } from "@/lib/validation/auth";
import { useAuthSubmit } from "./useAuthSubmit";

/** Log in with email and password (Formik + Yup). */
export default function LoginForm() {
  const { onSubmit, formError } = useAuthSubmit<LoginValues>((v) => login({ ...v, remember: !!v.remember }));
  return (
    <Formik initialValues={loginInitial} validationSchema={loginSchema} onSubmit={onSubmit}>
      <Form noValidate className="flex flex-col gap-5">
        {formError && <FormAlert>{formError}</FormAlert>}
        <TextField name="email" type="email" label="Email" autoComplete="email" inputMode="email" placeholder="name@example.com" />
        <PasswordField name="password" label="Password" autoComplete="current-password" />
        <CheckboxField name="remember" label="Keep me logged in on this device" />
        <SubmitButton pendingLabel="Logging in">Log in</SubmitButton>
      </Form>
    </Formik>
  );
}
