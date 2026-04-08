/**
 * UWS-PRO TERMINAL 核心逻辑脚本 (曲线平滑 & 200cm量程优化)
 */

// 1. 初始化 ECharts 图表
const chartDom = document.getElementById('chart-container');
const myChart = echarts.init(chartDom, 'dark'); 
let dataHistory = [];
const maxPoints = 50; // 适当增加点数，让平滑效果更细腻

const option = {
    backgroundColor: 'transparent',
    title: { 
        text: '实时距离波动曲线 (0-200cm)', 
        left: 'center', 
        textStyle: { color: 'rgba(255,255,255,0.4)', fontWeight: 'lighter', fontSize: 16 } 
    },
    tooltip: { 
        trigger: 'axis', 
        backgroundColor: 'rgba(0,0,0,0.8)', 
        borderColor: '#00f2ff', 
        textStyle: { color: '#fff' } 
    },
    xAxis: { 
        type: 'category', 
        boundaryGap: false, 
        data: [], 
        axisLine: { lineStyle: { color: '#333' } },
        splitLine: { show: false }
    },
    yAxis: { 
        type: 'value', 
        name: '距离 (cm)',
        min: 0, 
        max: 200, // 固定量程为 200cm
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.05)' } },
        axisLabel: { color: '#666' }
    },
    series: [{
        name: '实测距离',
        type: 'line',
        smooth: 0.4, // 开启平滑显示 (0.4 是最平衡的弧度)
        symbol: 'none', // 隐藏每一个点的小圆圈，让线条更纯粹
        lineStyle: { 
            width: 4, 
            color: '#00f2ff',
            shadowBlur: 15, 
            shadowColor: 'rgba(0,242,255,0.6)' 
        },
        areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: 'rgba(0, 242, 255, 0.4)' },
                { offset: 1, color: 'rgba(0, 242, 255, 0)' }
            ])
        },
        data: []
    }]
};
myChart.setOption(option);

const connectBtn = document.getElementById('connectBtn');
const statusText = document.getElementById('status-text');
const statusIcon = document.getElementById('status-icon');
const distanceVal = document.getElementById('distance-val');
const logPanel = document.getElementById('log-panel');

let bluetoothDevice;
let bluetoothCharacteristic;
let receivedBuffer = "";

// 系统日志
function log(msg) {
    const time = new Date().toLocaleTimeString().split(' ')[0];
    const newLog = document.createElement('div');
    newLog.innerHTML = `<span style="color: #555">[${time}]</span> <span style="color: #00f2ff">></span> ${msg}`;
    logPanel.appendChild(newLog);
    logPanel.scrollTop = logPanel.scrollHeight;
}

// 数据解析逻辑
function parseData(data) {
    receivedBuffer += data;
    let lines = receivedBuffer.split('\r\n'); 
    receivedBuffer = lines.pop(); 

    lines.forEach(line => {
        const match = line.match(/Distance: ([\d.]+) cm/);
        if (match) {
            const val = parseFloat(match[1]);
            updateUI(val);
        }
    });
}

// UI 与 图表实时更新
function updateUI(value) {
    // 限制显示数值在0-200以内（防止溢出显示异常）
    const displayVal = value > 200 ? 200 : value;

    // 报警颜色：小于20cm变红
    if (value < 20) {
        distanceVal.style.color = "#ff3e3e"; 
        distanceVal.style.textShadow = "0 0 25px #ff3e3e";
    } else {
        distanceVal.style.color = "#00f2ff";
        distanceVal.style.textShadow = "0 0 25px rgba(0, 242, 255, 0.3)";
    }
    
    distanceVal.innerText = value.toFixed(1);

    const now = new Date().toLocaleTimeString().split(' ')[0];
    dataHistory.push(displayVal);
    const xData = option.xAxis.data;
    xData.push(now);

    if (dataHistory.length > maxPoints) {
        dataHistory.shift();
        xData.shift();
    }

    myChart.setOption({
        xAxis: { data: xData },
        series: [{ data: dataHistory }]
    });
}

// 蓝牙连接逻辑 (Web Bluetooth API)
async function onConnectButtonClick() {
    if (bluetoothDevice && bluetoothDevice.gatt.connected) {
        try {
            log("正在安全断开连接...");
            await bluetoothDevice.gatt.disconnect();
            onDisconnected();
        } catch (error) {
            log("断开失败: " + error.message);
        }
        return;
    }

    try {
        log("搜索 HC-05 蓝牙设备...");
        bluetoothDevice = await navigator.bluetooth.requestDevice({
            filters: [{ namePrefix: 'HC-05' }], 
            optionalServices: ['0000ffe0-0000-1000-8000-00805f9b34fb'] 
        });

        bluetoothDevice.addEventListener('gattserverdisconnected', onDisconnected);

        log("建立 GATT 握手...");
        const server = await bluetoothDevice.gatt.connect();

        log("获取通信服务...");
        const service = await server.getPrimaryService('0000ffe0-0000-1000-8000-00805f9b34fb');

        log("开启实时数据订阅...");
        bluetoothCharacteristic = await service.getCharacteristic('0000ffe1-0000-1000-8000-00805f9b34fb');

        await bluetoothCharacteristic.startNotifications();
        bluetoothCharacteristic.addEventListener('characteristicvaluechanged', (event) => {
            const value = event.target.value;
            const decoder = new TextDecoder('utf-8');
            const str = decoder.decode(value);
            parseData(str);
        });

        statusText.innerText = "已连接: " + bluetoothDevice.name;
        statusText.style.color = "#00ff88";
        statusIcon.className = "status-indicator status-online";
        connectBtn.innerText = "断开蓝牙链路";
        log("连接成功！接收频率同步 STM32 发送频率...");

    } catch (error) {
        log("连接错误: " + error.message);
        bluetoothDevice = null;
    }
}

function onDisconnected() {
    statusText.innerText = "未连接，等待操作";
    statusText.style.color = "rgba(255,255,255,0.6)";
    statusIcon.className = "status-indicator status-offline";
    connectBtn.innerText = "连接蓝牙模块";
    log("蓝牙链路已主动断开");
    
    bluetoothDevice = null;
    bluetoothCharacteristic = null;
    distanceVal.innerText = "--.-";
}

connectBtn.addEventListener('click', onConnectButtonClick);
window.onresize = () => myChart.resize();
