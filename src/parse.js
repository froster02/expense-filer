// Turns the text of a bank or card alert into a transaction, or null when it is not one.
// Raise PARSER when a pattern is added: each account then re-reads its saved emails once,
// so alerts that were skipped before are picked up.
export const PARSER = 2;
export const num=s=>parseFloat(String(s).replace(/,/g,''));
export const clean=t=>String(t||'').replace(/\[image:[^\]]*\]/g,' ').replace(/<https?:[^>]*>/g,' ').replace(/\*+([^*\n]{1,60}?)\*+/g,'$1').replace(/&#39;/g,"'").replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/&quot;/g,'"').replace(/\|/g,' ').replace(/\s+/g,' ');
export const tidy=s=>String(s||'').replace(/\s+/g,' ').replace(/[.,]+$/,'').trim();
const A='([\\d,]+(?:\\.\\d+)?)';
const R=[
 [new RegExp('Credit Card xx(\\d{4}) was used for a transaction of INR '+A+' at (.+?) on \\d','i'),m=>({d:'D',a:m[2],mer:m[3],via:'HSBC card '+m[1]})],
 [new RegExp('Credit card no ending with (\\d{4}),?\\s*has been used for INR '+A+' for payment to (.+?) on \\d','i'),m=>({d:'D',a:m[2],mer:m[3],via:'HSBC card '+m[1]})],
 [new RegExp('received credits of ₹ ?'+A+' on your HSBC credit card ending with (\\d{4})','i'),m=>({d:'C',a:m[1],mer:'HSBC card credit',via:'HSBC card '+m[2],cat:'Card credit'})],
 [new RegExp('ICICI Bank Credit Card (XX\\d{4}) has been used for a transaction of INR '+A+' on .*?Info: (.+?)\\. The Available','i'),m=>({d:'D',a:m[2],mer:m[3],via:'ICICI card '+m[1]})],
 [new RegExp('Transaction Amount: INR '+A+' Merchant Name: (.+?) Axis Bank Credit Card No\\.? ?(XX\\d{4})','i'),m=>({d:'D',a:m[1],mer:m[2],via:'Axis card '+m[3]})],
 [new RegExp('Amount Debited: INR '+A+' Account Number: (XX\\d+).*?Transaction Info: (.+?)(?: If this| Always|$)','i'),m=>({d:'D',a:m[1],mer:upi(m[3]),via:'Axis a/c '+m[2],weak:upi(m[3]).length<3})],
 [new RegExp('Amount Credited: INR '+A+' Account Number: (XX\\d+).*?Transaction Info: (.+?)(?: If this| Always|$)','i'),m=>({d:'C',a:m[1],mer:upi(m[3]),via:'Axis a/c '+m[2],weak:upi(m[3]).length<3})],
 [new RegExp('INR '+A+' has been debited from your A/c no\\. (XX\\d+) on [\\d-]+ [\\d:]+ at (.+?)(?:\\. |$)','i'),m=>({d:'D',a:m[1],mer:m[3],via:'Axis a/c '+m[2]})],
 [new RegExp('INR '+A+' has been credited to your A/c no\\. (XX\\d+) on [\\d-]+ [\\d:]+ (?:by|at|towards)? ?(.+?)(?:\\. |$)','i'),m=>({d:'C',a:m[1],mer:m[3],via:'Axis a/c '+m[2]})],
 [new RegExp('Rs\\.? ?'+A+' (?:is|has been) debited from (?:your )?account (?:ending )?\\**(\\d{4}) (?:towards|to) VPA (\\S+) \\(?(.+?)\\)? on \\d','i'),m=>({d:'D',a:m[1],mer:m[4],vpa:m[3],via:'HDFC a/c '+m[2]})],
 [new RegExp('Rs\\.? ?'+A+' is successfully credited to your account \\**(\\d{4}) by VPA (\\S+) (.+?) on \\d','i'),m=>({d:'C',a:m[1],mer:m[4],vpa:m[3],via:'HDFC a/c '+m[2]})],
 [new RegExp('Rs\\.? ?'+A+' has been successfully credited to your HDFC Bank account ending in (\\d{4})\\.(?:.*?Sender: (.+?) \\(VPA: ?(\\S+?)\\))?','i'),m=>({d:'C',a:m[1],mer:m[3]||'',vpa:m[4]||'',via:'HDFC a/c '+m[2],weak:!m[3]})],
 [new RegExp('Rs\\.? ?'+A+' is debited from your HDFC Bank Debit Card ending (\\d{4}) at (.+?) on \\d','i'),m=>({d:'D',a:m[1],mer:m[3],via:'HDFC debit card '+m[2]})],
 [new RegExp('Rs\\.? ?'+A+' has been debited from HDFC Bank Account Number \\S*?(\\d{4}) towards (.+?) with UMRN','i'),m=>({d:'D',a:m[1],mer:m[3],via:'HDFC a/c '+m[2],cat:'Investments'})],
 [new RegExp('Rs\\.? ?'+A+' (?:has been|is) credited to (?:your )?(?:HDFC Bank )?(?:a/c|account) (?:ending |no\\.? )?\\**X*(\\d{4}).*?(?:by|from|towards) (.+?)(?: on \\d|\\. |$)','i'),m=>({d:'C',a:m[1],mer:m[3],via:'HDFC a/c '+m[2]})],
 // The bank masks the payee on account to account payments, so there is no name to show.
 [new RegExp('Rs\\.? ?'+A+' (?:is|has been) debited from (?:your )?account (?:ending )?\\**(\\d{4}) to account \\S+ on \\d','i'),m=>({d:'D',a:m[1],mer:'Account transfer',via:'HDFC a/c '+m[2]})],
 [new RegExp('A/c no\\. (XX\\d+) has been debited with INR '+A+' on [\\d-]+ [\\d:]+ (?:IST )?by (.+?)(?:\\. |$)','i'),m=>({d:'D',a:m[2],mer:m[3],via:'Axis a/c '+m[1]})],
 [new RegExp('Pluxee Card has been credited with ₹ ?'+A+' on .{0,40}?as a reversal','i'),m=>({d:'C',a:m[1],mer:'Pluxee reversal',via:'Pluxee meal card',cat:'Cashback & refunds'})],
 [new RegExp('payment of ₹ ?'+A+' at (.+?) \\.','i'),m=>({d:'D',a:m[1],mer:m[2],via:'Pluxee meal card'})],
];
function upi(s){s=tidy(s);const p=s.split('/');return tidy(p.length>1?p[p.length-1]:s)}
export function parse(text){
  const t=clean(text);
  for(const [re,f] of R){const m=t.match(re);if(m){const o=f(m);o.a=num(o.a);o.mer=tidy(o.mer);if(!Number.isFinite(o.a)||!(o.a>0))return null;return o}}
  return null;
}
