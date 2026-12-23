import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAdminEmail, isReportsEmail, isAllowedEmail,
} from '../src/config/access.js';

test('akses Reports: admin dan azizfuadtri bisa, yang lain tidak', () => {
  assert.equal(isReportsEmail('dandy.pujist@gmail.com'), true);
  assert.equal(isReportsEmail('azizfuadtri@gmail.com'), true);
  assert.equal(isReportsEmail('AzizFuadTri@Gmail.com'), true);
  assert.equal(isReportsEmail('fuadaziztri@gmail.com'), false);
  assert.equal(isReportsEmail('ccmhalimonsite@gmail.com'), false);
  assert.equal(isReportsEmail('orang.lain@gmail.com'), false);
  assert.equal(isReportsEmail(''), false);
  assert.equal(isReportsEmail(undefined), false);
});

test('azizfuadtri bukan admin penuh (Kelola Dashboard/Kartu tetap admin)', () => {
  assert.equal(isAdminEmail('azizfuadtri@gmail.com'), false);
  assert.equal(isAdminEmail('dandy.pujist@gmail.com'), true);
});

test('azizfuadtri diizinkan login ke aplikasi', () => {
  assert.equal(isAllowedEmail('azizfuadtri@gmail.com'), true);
  assert.equal(isAllowedEmail('orang.lain@gmail.com'), false);
});
