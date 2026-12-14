"use client";

import { Form, Formik } from "formik";
import Link from "next/link";
import { CheckboxField, FormAlert, PasswordField, SubmitButton, TextField } from "@/components/forms";
import { register } from "@/lib/auth/api";
import { PASSWORD_RULES, registerInitial, registerSchema, type RegisterValues } from "@/lib/validation/auth";
import { useAuthSubmit } from "./useAuthSubmit";

const termsLink = "text-accent underline underline-offset-2 hover:text-accent-hover";

/** Create an account (Formik + Yup). */
export default function RegisterForm() {
  const { onSubmit, formError } = useAuthSubmit<RegisterValues>(register);
  return (
    <Formik initialValues={registerInitial} validationSchema={registerSchema} onSubmit={onSubmit}>
      <Form noValidate className="flex flex-col gap-5">
        {formError && <FormAlert>{formError}</FormAlert>}
        <TextField name="name" label="Name" autoComplete="name" placeholder="How we should address you" />
        <TextField name="email" type="email" label="Email" autoComplete="email" inputMode="email" placeholder="name@example.com" />
        <PasswordField name="password" label="Password" autoComplete="new-password" rules={PASSWORD_RULES} />
        <PasswordField name="confirmPassword" label="Confirm password" autoComplete="new-password" />
        <CheckboxField
          name="acceptTerms"
          label={
            <>
              I agree to the <Link href="/legal/terms" className={termsLink}>terms of service</Link> and have read the{" "}
              <Link href="/legal/risk-disclaimer" className={termsLink}>risk disclaimer</Link>.
            </>
          }
        />
        <SubmitButton pendingLabel="Creating account">Create account</SubmitButton>
      </Form>
    </Formik>
  );
}
