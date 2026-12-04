'use strict';

const CONFIG = {
    chainId: '0x88bb0',
    address: '0xe6c4b160e888e96f7d118a437ee6d4e23eaa33e3',
    balanceMethod: 'checkBlance()'
};
const selectors = {
    'checkBalance()': 'c71daccb',
    'checkBlance()': '2a7cc41f',
    'getBalance()': '12065fe0',
    'balances(address)': '27e235e3',
    'balanceOf(address)': '70a08231'
};
const ETH = 10n ** 18n;
const byId = id => document.getElementById(id);
const addressInput = byId('address');
const methodInput = byId('balanceMethod');
const transaction = byId('transaction');
let provider;
let account;
let contract;
let balanceData;
let busy = false;

addressInput.value = CONFIG.address;
methodInput.value = CONFIG.balanceMethod;
byId('settings').open = !CONFIG.address;

function status(message, error = false) {
    byId('status').textContent = message;
    byId('status').classList.toggle('error', error);
}

function updateButtons() {
    for (const button of document.querySelectorAll('.action')) {
        button.disabled = busy || !account || !contract;
    }
    byId('connect').disabled = busy;
    byId('apply').disabled = busy;
}

function toWei(value) {
    const match = /^(\d{1,78})(?:\.(\d{1,18}))?$/.exec(value.trim());
    if (!match) throw new Error('กรอกจำนวน ETH ที่มีทศนิยมไม่เกิน 18 ตำแหน่ง');
    const wei = BigInt(match[1]) * ETH + BigInt((match[2] || '').padEnd(18, '0'));
    if (wei < 1n || wei >= 2n ** 256n) throw new Error('จำนวน ETH อยู่นอกช่วงที่รองรับ');
    return wei;
}

function formatWei(amount) {
    const fractional = (amount % ETH).toString().padStart(18, '0').replace(/0+$/, '');
    return amount / ETH + (fractional ? '.' + fractional : '') + ' ETH';
}

async function checkNetwork() {
    if (await provider.request({ method: 'eth_chainId' }) !== CONFIG.chainId) {
        throw new Error('เลือก Ethereum Hoodi (560048) ใน MetaMask แล้วเชื่อมใหม่');
    }
}

async function readBalance(from, to, data) {
    const result = await provider.request({ method: 'eth_call', params: [{ from, to, data }, 'latest'] });
    if (!/^0x[0-9a-f]{64}$/i.test(result)) throw new Error('ฟังก์ชันอ่านยอดไม่ตรงกับสัญญาธนาคาร');
    return BigInt(result);
}

async function bindContract() {
    contract = undefined;
    byId('balance').textContent = '—';
    if (!account) throw new Error('เชื่อม MetaMask ก่อนตรวจสอบสัญญา');
    await checkNetwork();
    const candidate = addressInput.value.trim();
    if (!/^0x[0-9a-f]{40}$/i.test(candidate)) throw new Error('กรอก Contract Address ของสัญญาธนาคาร');
    const code = await provider.request({ method: 'eth_getCode', params: [candidate, 'latest'] });
    if (!code || code === '0x') throw new Error('ไม่พบสัญญาที่ที่อยู่นี้บน Hoodi');
    const method = methodInput.value;
    const data = '0x' + selectors[method] + (method.endsWith('(address)') ? account.slice(2).padStart(64, '0') : '');
    const balance = await readBalance(account, candidate, data);
    contract = candidate;
    balanceData = data;
    byId('balance').textContent = formatWei(balance);
    status('เชื่อมต่อสัญญาธนาคารแล้ว');
}

async function run(action) {
    if (busy) return;
    busy = true;
    updateButtons();
    try {
        await action();
    } catch (error) {
        status(error.code === 4001 ? 'ยกเลิกคำขอใน MetaMask' : error.message || 'ทำรายการไม่สำเร็จ', true);
    } finally {
        busy = false;
        updateButtons();
    }
}

function disconnectView(message) {
    account = undefined;
    contract = undefined;
    byId('wallet').textContent = 'ยังไม่ได้เชื่อมกระเป๋า';
    byId('balance').textContent = '—';
    status(message);
    updateButtons();
}

byId('connect').addEventListener('click', () => run(async () => {
    const injected = window.ethereum;
    const metamask = injected?.providers?.find(item => item.isMetaMask) || injected;
    if (!metamask?.isMetaMask) throw new Error('เปิดหน้านี้ในเบราว์เซอร์ที่ติดตั้ง MetaMask');
    if (provider !== metamask) {
        provider = metamask;
        provider.on('accountsChanged', () => disconnectView('บัญชีเปลี่ยน กรุณาเชื่อมใหม่'));
        provider.on('chainChanged', () => disconnectView('เครือข่ายเปลี่ยน กรุณาเชื่อมใหม่'));
        provider.on('disconnect', () => disconnectView('กระเป๋าตัดการเชื่อมต่อ'));
    }
    [account] = await provider.request({ method: 'eth_requestAccounts' });
    if (!account) throw new Error('ไม่พบบัญชี MetaMask');
    byId('wallet').textContent = account;
    await checkNetwork();
    if (addressInput.value.trim()) await bindContract();
    else status('เชื่อมกระเป๋าแล้ว กรุณาระบุ Contract Address');
}));

byId('apply').addEventListener('click', () => run(bindContract));
for (const field of [addressInput, methodInput]) {
    field.addEventListener('input', () => {
        contract = undefined;
        byId('balance').textContent = '—';
        updateButtons();
    });
}
byId('refresh').addEventListener('click', () => run(async () => {
    await checkNetwork();
    byId('balance').textContent = formatWei(await readBalance(account, contract, balanceData));
    status('อัปเดตยอดคงเหลือแล้ว');
}));

for (const action of ['deposit', 'withdraw']) {
    const form = byId(action);
    form.addEventListener('submit', event => {
        event.preventDefault();
        run(async () => {
            if (!contract || !account) throw new Error('เชื่อมกระเป๋าและสัญญาก่อนทำรายการ');
            await checkNetwork();
            const from = account;
            const to = contract;
            const dataForBalance = balanceData;
            const amount = toWei(form.elements.amount.value);
            const hex = amount.toString(16);
            const params = action === 'deposit'
                ? { from, to, value: '0x' + hex, data: '0xd0e30db0' }
                : { from, to, data: '0x2e1a7d4d' + hex.padStart(64, '0') };

            transaction.hidden = true;
            status('ตรวจสอบธุรกรรมใน MetaMask แล้วกดยืนยัน');
            const hash = await provider.request({ method: 'eth_sendTransaction', params: [params] });
            if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw new Error('ไม่ได้รับแฮชธุรกรรมที่ถูกต้อง');
            transaction.href = 'https://eth-hoodi.blockscout.com/tx/' + hash;
            transaction.hidden = false;
            status('ส่งธุรกรรมแล้ว กำลังรอการยืนยันบน Hoodi');
            for (let attempt = 0; attempt < 40; attempt++) {
                if (account !== from || contract !== to) return;
                const receipt = await provider.request({ method: 'eth_getTransactionReceipt', params: [hash] });
                if (receipt) {
                    if (receipt.status !== '0x1') throw new Error('ธุรกรรมไม่สำเร็จบน Hoodi');
                    form.reset();
                    status('ธุรกรรมสำเร็จ');
                    try {
                        const balance = await readBalance(from, to, dataForBalance);
                        if (account === from && contract === to) byId('balance').textContent = formatWei(balance);
                    } catch {
                        status('ธุรกรรมสำเร็จ กรุณากดตรวจสอบยอดเพื่ออัปเดต');
                    }
                    return;
                }
                await new Promise(resolve => setTimeout(resolve, 1500));
            }
            status('ธุรกรรมยังรอการยืนยัน ติดตามได้จากลิงก์ด้านล่าง');
        });
    });
}

