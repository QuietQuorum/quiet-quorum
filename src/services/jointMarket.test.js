import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jointProbability } from './jointMarket.js';
import { builderPrice } from './practice.js';

test('joint cells reproduce both market marginals', () => {
  const model = {result:[.55,.25,.20],under:.46,line:2.5};
  const cells = model.result.map((_,i) => ['under','over'].map(side => jointProbability(model,i,side)));
  for (const [i,[under,over]] of cells.entries()) {
    assert.ok(under>0 && over>0);
    assert.ok(Math.abs(under+over-model.result[i])<1e-7);
  }
  assert.ok(Math.abs(cells.reduce((sum,row)=>sum+row[0],0)-model.under)<1e-7);
});

test('under half a goal precludes a home win', () => {
  const model = {result:[.50,.30,.20],under:.10,line:.5,names:['H','Draw','A'],load:1.04};
  assert.equal(jointProbability(model,0,'under'),0);
  const legs=[{matchId:1,selection:'H',price:1.9},{matchId:1,market:'total',line:.5,side:'under',jointModel:model,price:9}];
  assert.ok(Number.isNaN(builderPrice(legs)));
  assert.equal(builderPrice([{matchId:1,price:2},{matchId:2,price:1.5}]),3);
});

