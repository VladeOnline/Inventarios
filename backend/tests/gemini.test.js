const { askGemini } = require('../src/gemini');

describe('Gemini', () => {
  it('informa cuando no hay clave', async () => {
    expect(await askGemini('Hola', { key: '' })).toEqual({ available: false, reason: 'not_configured' });
  });
  it('envia la pregunta y lee la respuesta sin enviar inventario', async () => {
    let sent;
    const fakeFetch = async (url, options) => {
      sent = { url, options };
      return { ok: true, json: async () => ({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Hola' }] }] }) };
    };
    expect(await askGemini('Una consulta', { key: 'test', model: 'test-model', fetch: fakeFetch })).toEqual({ available: true, answer: 'Hola' });
    expect(JSON.parse(sent.options.body).input).toBe('Una consulta');
    expect(JSON.parse(sent.options.body).store).toBe(false);
  });
  it('no expone errores del proveedor', async () => {
    const result = await askGemini('Hola', { key: 'test', fetch: async () => { throw new Error('secret'); } });
    expect(result).toEqual({ available: false, reason: 'provider_unavailable' });
  });
  it('solo incorpora inventario cuando se solicita', async () => {
    let sent;
    await askGemini('Cuántos hay', { key: 'test', inventory: [{ name: 'Ejemplo', stock: '2' }], fetch: async (url, options) => { sent = JSON.parse(options.body); return { ok: true, json: async () => ({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Dos' }] }] }) }; } });
    expect(JSON.parse(sent.input).inventario[0].stock).toBe('2');
  });
  it('devuelve una propuesta sin ejecutar cambios', async () => {
    let sent;
    const result = await askGemini('Crear bodega Nueva', { key: 'test', actions: true, fetch: async (url, options) => {
      sent = JSON.parse(options.body);
      return { ok: true, json: async () => ({ steps: [{ type: 'function_call', name: 'proponer_accion', arguments: { tipo: 'crear_bodega', nombre: 'Nueva' } }] }) };
    } });
    expect(sent.tools[0].name).toBe('proponer_accion');
    expect(result.proposal).toEqual({ tipo: 'crear_bodega', nombre: 'Nueva' });
  });
  it('rechaza propuestas múltiples en una sola consulta', async () => {
    const result = await askGemini('Crear dos bodegas', { key: 'test', actions: true, fetch: async () => ({ ok: true, json: async () => ({ steps: [{ type: 'function_call', name: 'proponer_accion', arguments: {} }, { type: 'function_call', name: 'proponer_accion', arguments: {} }] }) }) });
    expect(result.proposal).toBeUndefined();
    expect(result.answer).toContain('una operación a la vez');
  });
});
