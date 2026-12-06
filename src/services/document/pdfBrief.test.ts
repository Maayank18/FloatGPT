import assert from 'node:assert/strict';
import { blocksFromDraft, isPdfTopic, pdfBody, pdfTopic, titleFromTopic } from './pdfBrief';

assert.equal(pdfBody('/pdf create a pdf on india'), 'create a pdf on india');
assert.equal(pdfBody('/doc weekly status update'), 'weekly status update');
assert.equal(pdfBody('make a pdf: shipping notes'), 'shipping notes');
assert.equal(isPdfTopic('create a pdf on india'), true);
assert.equal(pdfTopic('create a pdf on india'), 'india');
assert.equal(titleFromTopic('india'), 'India');
assert.equal(isPdfTopic('We agreed to ship on Friday. The Mac build stays behind.'), false);
assert.equal(isPdfTopic('weekly update'), false);

const shaped = blocksFromDraft(`TITLE: India
## Geography
India is in South Asia. The capital is New Delhi.
- The Himalaya form the northern border
`, 'India');
assert.equal(shaped.title, 'India');
assert.equal(shaped.blocks[0].text, 'India');
assert.ok(shaped.blocks.some((block) => block.type === 'paragraph' && block.text?.includes('New Delhi')));
assert.ok(shaped.blocks.some((block) => block.type === 'bullet' && block.items?.[0]?.includes('Himalaya')));

console.log('pdf brief checks passed');
