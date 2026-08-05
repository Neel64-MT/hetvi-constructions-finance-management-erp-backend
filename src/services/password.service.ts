import argon2 from 'argon2'
import { env } from '../config/env.js'

const argon2Options = (): argon2.Options & { raw?: false } => ({
  type: argon2.argon2id,
  memoryCost: env.ARGON2_MEMORY,
  timeCost: env.ARGON2_TIME,
  parallelism: env.ARGON2_PARALLELISM,
})

export class PasswordService {
  hash(plain: string): Promise<string> {
    return argon2.hash(plain, argon2Options())
  }

  verify(hash: string, plain: string): Promise<boolean> {
    return argon2.verify(hash, plain)
  }
}

export const passwordService = new PasswordService()
