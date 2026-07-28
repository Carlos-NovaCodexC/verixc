export const copy = {
  common: {
    loading: "Cargando…",
    brand: "VERIXC",
  },
  login: {
    title: "VERIXC",
    emailLabel: "Email",
    passwordLabel: "Contraseña",
    submit: "Ingresar",
    submitting: "Ingresando…",
    invalidCredentials: "Credenciales inválidas.",
  },
  changePassword: {
    title: "Establece una nueva contraseña",
    subtitle: "Tu contraseña temporal debe cambiarse antes de continuar.",
    newPasswordLabel: "Nueva contraseña",
    confirmPasswordLabel: "Confirmar contraseña",
    mismatchError: "Las contraseñas no coinciden.",
    genericError: "No se pudo actualizar la contraseña.",
    submit: "Continuar",
    submitting: "Guardando…",
  },
  enrollTotp: {
    title: "Activa la verificación en dos pasos",
    generatingCode: "Generando código…",
    enrollError: "No se pudo generar el código de verificación. Vuelve a intentarlo desde el inicio de sesión.",
    qrAlt: "Código QR para Google Authenticator",
    manualCode: (secret: string) => `Código manual: ${secret}`,
    codeLabel: "Código de 6 dígitos",
    invalidCode: "Código inválido.",
    submit: "Confirmar",
  },
  verifyTotp: {
    title: "Verifica tu identidad",
    codeLabel: "Código de autenticación o de respaldo",
    invalidCode: "Código inválido.",
    submit: "Verificar",
    submitting: "Verificando…",
  },
  backupCodes: {
    title: "Guarda tus códigos de respaldo",
    description:
      "Son la única forma de recuperar el acceso si pierdes tu dispositivo de autenticación. Cada uno se usa una sola vez. No se mostrarán de nuevo.",
    acknowledge: "Ya guardé mis códigos, continuar",
  },
  users: {
    title: "Usuarios Operador",
    emailPlaceholder: "email@verixc.com",
    createSubmit: "Crear Operador",
    temporaryPasswordNotice: "Contraseña temporal (compártela de forma segura, no se mostrará de nuevo):",
    inactiveTag: "(inactivo)",
    resetPassword: "Resetear contraseña",
    deactivate: "Desactivar",
  },
  shell: {
    usersLink: "Usuarios",
    logout: "Cerrar sesión",
  },
  dashboard: {
    welcome: "Bienvenido a VERIXC. El contenido de este panel llegará con los próximos módulos.",
  },
} as const;
