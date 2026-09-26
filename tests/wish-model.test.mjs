import test from 'node:test';
import assert from 'node:assert/strict';
import {createWish,orderWishes} from '../dist/wish-model.js';

test('wish supports a date, sale, or considering timing',()=>{
  const dated=createWish({name:'靴',buyTiming:'date',buyDate:'2026-10-01',memo:''});
  assert.equal(dated.buyDate,'2026-10-01');
  assert.equal(createWish({name:'服',buyTiming:'sale',memo:''}).buyDate,null);
  assert.equal(createWish({name:'机',buyTiming:'considering',memo:''}).buyDate,null);
  assert.throws(()=>createWish({name:'靴',buyTiming:'date',buyDate:''}),/日付/);
});

test('wishlist keeps its saved manual order',()=>{
  const a={id:'a',createdAt:1},b={id:'b',createdAt:2};
  assert.deepEqual(orderWishes([a,b],['b','a']).map(item=>item.id),['b','a']);
});
