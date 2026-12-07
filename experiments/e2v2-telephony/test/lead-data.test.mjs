import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LEAD_FIELDS,
  classifyProducts,
  maskLeadData,
  mergeLeadData,
  normalizeBrazilianPhone,
  normalizeEmail,
} from '../src/lead-data.mjs';

/** Persona FICTÍCIA do roteiro da L1 (RUNBOOK). */
const FICTITIOUS = {
  name: 'Roberto Lima',
  company: 'Gases Sul Indústria Ltda',
  role: 'Gerente de Manutenção',
  phone: '(11) 95555-0123',
  email: 'Roberto.Lima@gasessul.exemplo.com.br',
  productsOfInterest: 'manômetros, válvulas criogênicas, calibração',
  need: 'Trocar manômetros da linha de oxigênio e calibrar transmissores de pressão',
};

test('telefone: plano brasileiro, com ou sem +55, máscara ou zero do DDD', () => {
  for (const input of ['(11) 95555-0123', '11955550123', '+55 11 95555-0123', '011 95555-0123']) {
    assert.deepEqual(normalizeBrazilianPhone(input), { value: '+5511955550123' }, input);
  }
  assert.deepEqual(normalizeBrazilianPhone('(19) 3555-0123'), { value: '+551935550123' });
  assert.equal(normalizeBrazilianPhone('11 85555-0123').error, 'INVALID_MOBILE');
  assert.equal(normalizeBrazilianPhone('11 9555-012').error, 'INVALID_LENGTH');
  assert.equal(normalizeBrazilianPhone('10 95555-0123').error, 'INVALID_DDD');
  assert.equal(normalizeBrazilianPhone('11 15555-012').error, 'INVALID_LANDLINE');
});

test('e-mail: normalizado; arroba falado ou domínio incompleto é inválido', () => {
  assert.deepEqual(normalizeEmail(' Roberto.Lima@GasesSul.exemplo.com.br '), {
    value: 'roberto.lima@gasessul.exemplo.com.br',
  });
  for (const bad of [
    'roberto arroba gasessul.com.br',
    'roberto@gasessul',
    'roberto@',
    '@x.com',
    'a b@x.com',
  ]) {
    assert.equal(normalizeEmail(bad).error, 'INVALID_FORMAT', bad);
  }
});

test('produtos: categorias do portfólio informado; criogênica não vira válvula industrial', () => {
  assert.deepEqual(classifyProducts(FICTITIOUS.productsOfInterest).value.categories, [
    'PRESSAO',
    'SERVICOS',
    'VALVULAS_CRIOGENICAS',
  ]);
  assert.deepEqual(classifyProducts('transmissor de pressão e medidor de vazão').value.categories, [
    'PRESSAO',
    'TRANSMISSORES_SENSORES',
    'VAZAO',
  ]);
  assert.deepEqual(classifyProducts('bomba hidráulica').value.categories, ['OUTRO']);
  assert.equal(classifyProducts('').error, 'EMPTY');
});

test('envio completo de dados fictícios: tudo aceito, nada faltando', () => {
  const { accepted, invalid, missing } = mergeLeadData(null, FICTITIOUS);
  assert.deepEqual(invalid, []);
  assert.deepEqual(missing, []);
  assert.deepEqual(Object.keys(accepted).sort(), [...LEAD_FIELDS].sort());
  assert.equal(accepted.phone, '+5511955550123');
});

test('envio incremental: inválido não apaga o válido; faltantes e chaves estranhas listados', () => {
  const first = mergeLeadData(null, {
    name: 'Roberto Lima',
    email: 'roberto arroba gasessul',
    cpf: '000',
  });
  assert.deepEqual(first.invalid, [{ field: 'email', reason: 'INVALID_FORMAT' }]);
  assert.deepEqual(first.ignored, ['cpf']);
  assert.equal(first.accepted.cpf, undefined);
  assert.deepEqual(first.missing, [
    'company',
    'role',
    'phone',
    'email',
    'productsOfInterest',
    'need',
  ]);
  const second = mergeLeadData(first.accepted, {
    email: 'roberto@gasessul.exemplo.com.br',
    name: '',
  });
  assert.equal(second.accepted.name, 'Roberto Lima');
  assert.equal(second.accepted.email, 'roberto@gasessul.exemplo.com.br');
  assert.deepEqual(mergeLeadData(null, { name: '1234' }).invalid, [
    { field: 'name', reason: 'INVALID_CHARACTERS' },
  ]);
  assert.deepEqual(mergeLeadData(null, { need: 'x'.repeat(301) }).invalid, [
    { field: 'need', reason: 'TOO_LONG' },
  ]);
});

test('máscara: nenhum valor pessoal em claro na evidência redigida', () => {
  const masked = maskLeadData(mergeLeadData(null, FICTITIOUS).accepted);
  const text = JSON.stringify(masked);
  for (const value of [
    'Roberto',
    'Gases Sul',
    'Gerente',
    '955550123',
    'roberto.lima',
    'oxigênio',
  ]) {
    assert.equal(text.includes(value), false, value);
  }
  assert.equal(masked.email, 'r***@gasessul.exemplo.com.br');
  assert.equal(masked.phone, '+5511*****23');
  assert.deepEqual(masked.productsOfInterest.categories, [
    'PRESSAO',
    'SERVICOS',
    'VALVULAS_CRIOGENICAS',
  ]);
});
