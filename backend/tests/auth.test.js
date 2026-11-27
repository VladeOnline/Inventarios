const { hashPassword, verifyPassword, signToken, verifyToken } = require('../src/auth');

describe('autenticacion', () => {
  it('guarda un hash y verifica la contrasena sin guardar el texto', async () => {
    const hash = await hashPassword('clave-segura-123');
    expect(hash).not.toContain('clave-segura-123');
    expect(await verifyPassword('clave-segura-123', hash)).toBe(true);
    expect(await verifyPassword('incorrecta', hash)).toBe(false);
  });
  it('rechaza tokens alterados', () => {
    process.env.JWT_SECRET = 'una-clave-de-prueba-de-mas-de-32-caracteres';
    const token = signToken({ id: 7 });
    expect(verifyToken(token)).toBe(7);
    const [header, payload] = token.split('.');
    expect(() => verifyToken(`${header}.${payload}.firma-falsa`)).toThrow();
  });
});
