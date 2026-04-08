#include "stm32f10x.h"
#include "stm32f10x_gpio.h"
#include "stm32f10x_rcc.h"
#include "stm32f10x_usart.h"
#include <stdio.h>

/*
 * ================================================================
 * 接线说明 (Wiring):
 *
 * 1. HC-SR04 超声波模块:
 *    - VCC  -> 5V (STM32 5V 引脚)
 *    - GND  -> GND
 *    - Trig -> PB0
 *    - Echo -> PB1 (⚠️注意：需要电阻分压后再接，或接耐5V引脚)
 *
 * 2. HC-05 蓝牙模块:
 *    - VCC  -> 3.3V 或 5V
 *    - GND  -> GND
 *    - TXD  -> PA10 (STM32 USART1_RX)
 *    - RXD  -> PA9  (STM32 USART1_TX)
 * ================================================================
 */

/**
 * @brief 微秒级延时函数 (软件循环实现)
 */
void Delay_us(uint32_t us)
{
    uint32_t i = us * 12; // 72MHz 下大约 12 次循环为 1us
    while (i--)
        ;
}

/**
 * @brief 毫秒级延时函数
 */
void Delay_ms(uint32_t ms)
{
    while (ms--)
    {
        Delay_us(1000);
    }
}

/**
 * @brief USART1 初始化 (用于蓝牙传输和调试)
 * 波特率: 9600
 */
void USART1_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    USART_InitTypeDef USART_InitStructure;

    RCC_APB2PeriphClockCmd(RCC_APB2Periph_USART1 | RCC_APB2Periph_GPIOA, ENABLE);

    // PA9 TX: 复用推挽输出
    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_9;
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF_PP;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_50MHz;
    GPIO_Init(GPIOA, &GPIO_InitStructure);

    // PA10 RX: 浮空输入
    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_10;
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_IN_FLOATING;
    GPIO_Init(GPIOA, &GPIO_InitStructure);

    USART_InitStructure.USART_BaudRate = 9600;
    USART_InitStructure.USART_WordLength = USART_WordLength_8b;
    USART_InitStructure.USART_StopBits = USART_StopBits_1;
    USART_InitStructure.USART_Parity = USART_Parity_No;
    USART_InitStructure.USART_HardwareFlowControl = USART_HardwareFlowControl_None;
    USART_InitStructure.USART_Mode = USART_Mode_Tx | USART_Mode_Rx;

    USART_Init(USART1, &USART_InitStructure);
    USART_Cmd(USART1, ENABLE);
}

/**
 * @brief printf 重定向到串口 1
 */
int fputc(int ch, FILE *f)
{
    USART_SendData(USART1, (uint8_t)ch);
    while (USART_GetFlagStatus(USART1, USART_FLAG_TXE) == RESET)
        ;
    return ch;
}

/**
 * @brief HC-SR04 引脚初始化
 */
void HCSR04_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;

    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOB, ENABLE);

    // PB0 Trig: 推挽输出
    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_0;
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_Out_PP;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_50MHz;
    GPIO_Init(GPIOB, &GPIO_InitStructure);

    // PB1 Echo: 浮空输入
    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_1;
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_IN_FLOATING;
    GPIO_Init(GPIOB, &GPIO_InitStructure);

    GPIO_ResetBits(GPIOB, GPIO_Pin_0); // 初始低电平
}

/**
 * @brief 获取超声波距离 (单位: cm)
 */
float HCSR04_GetDistance(void)
{
    uint32_t timeout;
    uint32_t ticks = 0;

    // 1. 发送 20us 触发脉冲
    GPIO_SetBits(GPIOB, GPIO_Pin_0);
    Delay_us(20);
    GPIO_ResetBits(GPIOB, GPIO_Pin_0);

    // 2. 等待 Echo 变高 (超时 100ms)
    timeout = 1000000;
    while (GPIO_ReadInputDataBit(GPIOB, GPIO_Pin_1) == RESET)
    {
        if (timeout-- == 0)
            return -1.0f;
    }

    // 3. 开始计时 (利用 SysTick)
    SysTick->LOAD = 0xFFFFFF;
    SysTick->VAL = 0x00;
    SysTick->CTRL = 0x05;

    // 4. 等待 Echo 变低
    timeout = 1000000;
    while (GPIO_ReadInputDataBit(GPIOB, GPIO_Pin_1) == SET)
    {
        if (SysTick->CTRL & 0x10000)
            break;
        if (timeout-- == 0)
            break;
    }

    ticks = 0xFFFFFF - SysTick->VAL;
    SysTick->CTRL = 0x00;

    // 5. 计算距离 (cm)
    // 72MHz 下，1us = 72 ticks
    // 距离 = (时间us * 0.0343) / 2 = 时间us / 58.3
    float distance = (float)ticks / 72.0f / 58.3f;

    return distance;
}

/**
 * @brief 解决标准库断言报错
 */
void assert_param(int expr) {}

/**
 * @brief 主程序
 */
int main(void)
{
    float distance = 0;

    SystemInit();
    USART1_Init();
    HCSR04_Init();

    printf("\r\n--- HC-SR04 Bluetooth Distance System ---\r\n");

    while (1)
    {
        distance = HCSR04_GetDistance();

        if (distance > 0 && distance < 450)
        {
            printf("Distance: %.2f cm\r\n", distance);
        }
        else
        {
            printf("Error: Measurement failed!\r\n");
        }

        Delay_ms(500); // 采样间隔
    }
}

