import { z } from 'zod'
import { emailSchema, passwordSchema } from './common.validator.js'

/** Login accepts any non-empty password — complexity is enforced only on create/reset. */
const loginPasswordSchema = z.string().min(1, 'Required').max(128)

export const loginBodySchema = z
  .object({
    email: emailSchema,
    password: loginPasswordSchema,
    rememberMe: z.boolean().optional().default(false),
  })
  .strict()

export const signupBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Required').max(255),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Required'),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })

export const forgotPasswordBodySchema = z
  .object({
    email: emailSchema,
  })
  .strict()

export const resetPasswordBodySchema = z
  .object({
    token: z.string().min(1, 'Required').max(512),
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Required'),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })

export const updateMeBodySchema = z
  .object({
    email: emailSchema,
  })
  .strict()

export type LoginBody = z.infer<typeof loginBodySchema>
export type SignupBody = z.infer<typeof signupBodySchema>
export type ForgotPasswordBody = z.infer<typeof forgotPasswordBodySchema>
export type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>
export type UpdateMeBody = z.infer<typeof updateMeBodySchema>
