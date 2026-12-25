package com.godw.atlas.learn.theme;

/** 沙盘里的一个情境：对合成需求数据按天、按时段施加系数。 */
public record Scenario(String code, String name, String description, double[][] demandFactor, double[][] supplyFactor) {}
