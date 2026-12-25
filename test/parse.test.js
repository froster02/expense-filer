import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parse.js';

const pick=({d,a,mer,via,cat})=>({d,a,mer,via,cat});

test('HDFC payment to a masked account is a debit',()=>{
  const o=parse('❗ You have done a UPI txn. Check details! Dear Customer, Rs.12345.00 has been debited from account 1234 to account ******* on 01-12-26.Your UPI transaction reference number is 123456789012. For more details on Service charges and Fees, * click here.* <https://example.com>');
  assert.deepEqual(pick(o),{d:'D',a:12345,mer:'Account transfer',via:'HDFC a/c 1234',cat:undefined});
});

test('HDFC payment to a VPA keeps the payee',()=>{
  const o=parse('Dear Customer, Rs.250.00 has been debited from account 1234 to VPA shop@okbank SAMPLE SHOP on 01-12-26. Your UPI transaction reference number is 1.');
  assert.deepEqual([o.a,o.mer,o.vpa],[250,'SAMPLE SHOP','shop@okbank']);
});

test('Axis card charges on an account are a debit',()=>{
  const o=parse('We wish to inform you that your A/c no. XX1234 has been debited with INR 236.00 on 15-06-2026 10:11:12 IST by Dr Card Charges ANNUAL FEE. To check your available balance, please click here');
  assert.deepEqual(pick(o),{d:'D',a:236,mer:'Dr Card Charges ANNUAL FEE',via:'Axis a/c XX1234',cat:undefined});
});

test('Pluxee reversal is a refund',()=>{
  const o=parse('Transaction Reversal on your Pluxee Card Your Pluxee Card has been credited with ₹150.50 on Fri Nov 20 2026 10:11:12 as a reversal against a previous purchase txn done on Nov 20,2026 10:01:12.');
  assert.deepEqual(pick(o),{d:'C',a:150.5,mer:'Pluxee reversal',via:'Pluxee meal card',cat:'Cashback & refunds'});
});

test('reminders and declined payments are not transactions',()=>{
  assert.equal(parse('INR 199.00 for NETFLIX. Amount will be debited from your HDFC Bank Debit Card'),null);
  assert.equal(parse('Your payment for NETFLIX, set on your HDFC Bank Debit Card ending 1234, was declined. Transaction Details: Amount: INR 199.00'),null);
});
