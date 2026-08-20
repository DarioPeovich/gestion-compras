import argon2 from 'argon2'

export const generarPasswordHash = (password) =>
  argon2.hash(password, { type: argon2.argon2id })

export const verificarPassword = (passwordHash, password) =>
  argon2.verify(passwordHash, password)
