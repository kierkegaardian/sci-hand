import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, site, type Person } from './site.ts';
import { lookup, parseDoi } from '../src/paper-source.ts';

const doi = '10.1371/journal.pone.0253763';
const title = 'Fixture about counting observations';
const source = 'https://journals.plos.org/plosone/article?id='+doi;
const proposal = {doi,title,source,agreed:true,totals:true,target_totals:'Table 3, final row'};
const evidence = { location:'Table 3', outcome:'matches', evidence:'Private test calculation. 2 + 3 = 5.', explanation:'Only checked this row.',tool:'Manual',checked:true };
const decision = {decision:'consistent',rationale:'Reviewer-only note checking the totals.'};
const mockPaper = async ()=>new Response(`<article><article-id>${doi}</article-id><article-title>${title}</article-title><fig id="a"/></article>`);

async function setup() {
  const world=site();
  const [owner,alice,bob,admin,extra]=await Promise.all(['owner','alice','bob','admin','extra'].map(name=>world.person(name)));
  world.db.raw.prepare("UPDATE users SET role='admin' WHERE id=?").run(admin.id);
  const proposed=await owner.request('/papers',proposal);
  assert.equal(proposed.status,201,JSON.stringify(proposed.data));
  const paper='/papers/'+proposed.data.id;
  assert.equal((await alice.request(paper+'/open',{checked:true})).status,403);
  assert.equal((await admin.request(paper+'/open',{})).status,403);
  assert.equal((await alice.request('/papers')).data.jobs.length,0);
  assert.equal((await admin.request(paper+'/open',{checked:true})).status,200);
  const j=(await alice.request('/papers')).data.jobs[0];
  assert.match(j.instructions,/Table 3/);
  const job='/papers/'+j.id;
  const claim=async(user:Person,agent=false)=>user.request(job+'/reserve',{agreed:true,agent});
  return {world,owner,alice,bob,admin,extra,job,paper,claim};
}

test('blind reports, guarded decisions and private report download',async t=>{
  t.mock.method(globalThis,'fetch',mockPaper);
  const {world,owner,alice,bob,admin,extra,job,claim}=await setup();
  assert.equal((await claim(owner)).status,409);
  assert.equal((await alice.request(job+'/reserve',{})).status,400);
  const a=await claim(alice);
  assert.equal(a.status,201);
  assert.equal((await claim(alice)).status,409);
  const races=await Promise.all([claim(bob),claim(extra)]);
  assert.deepEqual(races.map(r=>r.status).sort(),[201,409]);
  const second=races[0].status===201?bob:extra;
  const b=races.find(r=>r.status===201)!;
  const url='/papers/'+a.data.id+'/submit';
  assert.equal((await second.request(url,evidence)).status,409);
  assert.equal((await alice.request(url,{...evidence,checked:false})).status,400);
  assert.equal((await alice.request(url,{...evidence,outcome:'allegation'})).status,400);
  assert.equal((await alice.request(url,evidence)).status,200);
  assert.equal((await alice.request(url,evidence)).status,409);
  assert.equal((await owner.request(job+'/decide',decision)).status,409);
  assert.equal((await owner.request(job+'/report.txt')).status,409);
  assert.equal((await second.request('/papers/'+b.data.id+'/submit',{...evidence,evidence:'Independent alternate computation.'})).status,200);
  assert.equal((await admin.request(job+'/decide',decision)).status,409);
  assert.equal((await owner.request(job+'/decide',decision)).status,200);
  assert.equal((await owner.request(job+'/decide',decision)).status,409);
  const report=await owner.request(job+'/report.txt');
  assert.equal(report.status,200);
  assert.match(report.data,/Private test calculation/);
  assert.match(report.data,/Independent alternate/);
  assert.match(report.data,/Reviewer-only/);
  assert.doesNotMatch(report.data,/alice|bob|extra/);
  assert.equal((await world.send('/api'+job+'/report')).status,401);
  assert.equal((await world.send('/api'+job+'/report.txt')).status,401);
  for (const user of [alice,second,admin,extra]) {
    assert.equal((await user.request(job+'/report.txt')).status,404);
    assert.equal((await user.request(job+'/report')).status,404);
    const desk=JSON.stringify((await user.request('/papers/desk')).data);
    assert.doesNotMatch(desk,/Reviewer-only/);
    if (user!==alice) assert.doesNotMatch(desk,/Private test calculation/);
    if (user!==second) assert.doesNotMatch(desk,/Independent alternate/);
  }
  assert.equal((await alice.request('/papers/desk')).data.mine[0].decision,'consistent');
  assert.doesNotMatch(await (await world.send('/api/papers')).text(),/Reviewer-only|Private test|Independent alternate/);
  assert.equal((await admin.request('/work')).data.reviews.length,0);
});

test('connected agents only receive explicitly assigned work and cannot read evidence',async t=>{
  t.mock.method(globalThis,'fetch',mockPaper);
  const {world,alice,bob,owner,claim}=await setup();
  const agent=await connect(world,alice);
  const agentB=await connect(world,bob);
  const a=await claim(alice);
  assert.ok((await agent.call('next_paper_check')).failed);
  assert.ok((await agent.call('submit_paper_check',{...evidence,entry:a.data.id})).failed);
  assert.equal((await alice.request('/papers/'+a.data.id+'/release',{})).status,200);
  const entry=(await claim(alice,true)).data.id;
  assert.equal(JSON.parse((await agent.call('next_paper_check')).text).assignment.id,entry);
  assert.ok((await agentB.call('next_paper_check',{entry})).failed);
  assert.ok((await agentB.call('submit_paper_check',{...evidence,entry})).failed);
  assert.equal((await alice.request('/papers/'+entry+'/submit',evidence)).status,409);
  assert.equal((await agent.call('submit_paper_check',{...evidence,entry})).failed,false);
  assert.ok((await agent.call('next_paper_check',{entry})).failed);
  assert.ok((await (await connect(world,owner)).call('next_paper_check')).failed);
});

test('expired reservations rotate and withdrawal immediately stops both paths',async t=>{
  t.mock.method(globalThis,'fetch',mockPaper);
  const {world,alice,bob,owner,claim,paper}=await setup();
  const first=(await claim(alice)).data.id;
  world.db.raw.exec('UPDATE paper_entries SET expires=0');
  const fresh=(await claim(alice)).data.id;
  assert.notEqual(first,fresh);
  assert.equal((await alice.request('/papers/'+first+'/submit',evidence)).status,409);
  await claim(bob,true);
  assert.equal((await alice.request(paper+'/withdraw',{})).status,404);
  assert.equal((await owner.request(paper+'/withdraw',{})).status,200);
  assert.equal((await alice.request('/papers/'+fresh+'/submit',evidence)).status,409);
  assert.ok((await (await connect(world,bob)).call('next_paper_check')).failed);
  assert.equal((await claim(alice)).status,409);
});

test('DOI import resolves a fixed provider, checks article identity and refuses unavailable full text',async t=>{
  assert.equal(parseDoi(source),doi);
  assert.equal(parseDoi('https://doi.org/'+doi.toUpperCase()),doi);
  assert.throws(()=>parseDoi('https://example.com/not-a-doi'));
  assert.throws(()=>parseDoi('10.1234/../private'));
  let oa=false;
  t.mock.method(globalThis,'fetch',async (url:string)=>{
    assert.equal(url,'https://api.openalex.org/works/https://doi.org/10.1234/abc');
    return Response.json({doi:'https://doi.org/10.1234/abc',title,open_access:{is_oa:oa,oa_url:'https://example.com/article'}});
  });
  await assert.rejects(lookup('10.1234/abc'),/free full text/);
  oa=true;
  assert.equal((await lookup('https://example.com/paper/10.1234/ABC')).source,'https://example.com/article');
});

test('PLOS XML download follows only its article store and indexes source links',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async (url:string,options:RequestInit)=>{
    assert.equal(options.redirect,'manual');
    calls++;
    if (calls===1) return Response.redirect('https://corpus-prod.ab123.r2.cloudflarestorage.com/doc.xml');
    assert.equal(url,'https://corpus-prod.ab123.r2.cloudflarestorage.com/doc.xml');
    return new Response(`<article-id>${doi}</article-id><article-title>Title</article-title>
      <fig id="pone.0253763.g002"><label>Fig 2</label></fig><ref id="ref01"/>`);
  });
  const paper=await lookup(doi);
  assert.equal(calls,2);
  assert.deepEqual(JSON.parse(paper.anchors),{'Fig 2':'pone-0253763-g002',References:'references'});
});
