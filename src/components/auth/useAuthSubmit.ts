"use client";

import type { FormikHelpers } from "formik";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthError } from "@/lib/auth/api";

/**
 * Shared submit logic for the auth forms: call the API, then go to `redirectTo`. On failure, field
 * errors from the server land on their fields (and count as touched so they show), and anything
 * else becomes the form-level `formError`.
 */
export function useAuthSubmit<V extends object>(request: (values: V) => Promise<unknown>, redirectTo = "/chart") {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);

  const onSubmit = async (values: V, helpers: FormikHelpers<V>) => {
    setFormError(null);
    try {
      await request(values);
      router.push(redirectTo);
    } catch (err) {
      if (err instanceof AuthError) {
        const fields = Object.keys(err.fieldErrors).filter((k) => k in values);
        if (fields.length) {
          helpers.setErrors(Object.fromEntries(fields.map((k) => [k, err.fieldErrors[k]])) as never);
          helpers.setTouched(Object.fromEntries(fields.map((k) => [k, true])) as never, false);
        }
        const leftover = Object.keys(err.fieldErrors).filter((k) => !(k in values)).map((k) => err.fieldErrors[k]);
        const msg = err.message || leftover[0];
        if (msg) setFormError(msg);
      } else {
        setFormError("Something went wrong. Try again.");
      }
    }
  };

  return { onSubmit, formError };
}
