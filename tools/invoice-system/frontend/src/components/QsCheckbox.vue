<!--
  From Uiverse.io by DaniloMGutavo - https://uiverse.io/DaniloMGutavo/stupid-mouse-85
  MIT License, Copyright (c) DaniloMGutavo (Danilo_Morais)

  说明：原样式的类名过于通用（.checkbox-container / .custom-checkbox / .checkmark），
  这里统一加 qs- 前缀并收进 scoped，避免和 Element Plus、全局样式互相污染；
  颜色、尺寸、动效保持原样。
-->
<script setup>
defineProps({
  modelValue: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])
</script>

<template>
  <label class="qs-checkbox" :class="{ 'is-disabled': disabled }">
    <input
      class="qs-checkbox__input"
      type="checkbox"
      :checked="modelValue"
      :disabled="disabled"
      @change="emit('update:modelValue', $event.target.checked)"
    />
    <span class="qs-checkbox__mark" />
  </label>
</template>

<style scoped>
.qs-checkbox {
  /* 原版是 25px 的独立演示尺寸，放进表格会把行撑高；这里缩到 16px 贴近表格默认复选框 */
  --qs-size: 16px;
  display: inline-block;
  position: relative;
  width: var(--qs-size);
  height: var(--qs-size);
  cursor: pointer;
  user-select: none;
  vertical-align: middle;
}

.qs-checkbox.is-disabled {
  cursor: not-allowed;
}

.qs-checkbox__input {
  position: absolute;
  opacity: 0;
  cursor: pointer;
  height: 0;
  width: 0;
}

.qs-checkbox__mark {
  position: absolute;
  top: 0;
  left: 0;
  height: var(--qs-size);
  width: var(--qs-size);
  background-color: #eee;
  border-radius: 3px;
  transition: background-color 0.3s;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
}

.qs-checkbox__mark:after {
  content: "";
  position: absolute;
  display: none;
  /* 勾形旋转后的视觉重心约在盒中心下方 2.6px，这里上移补偿，避免看起来偏下 */
  left: 5px;
  top: 0.5px;
  width: 4px;
  height: 8px;
  border: solid white;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}

.qs-checkbox__input:checked ~ .qs-checkbox__mark {
  background-color: #2196f3;
  box-shadow: 0 1px 3px rgba(33, 150, 243, 0.35);
}

.qs-checkbox__input:checked ~ .qs-checkbox__mark:after {
  display: block;
  animation: qs-check-anim 0.2s forwards;
}

@keyframes qs-check-anim {
  0% {
    height: 0;
  }

  100% {
    height: 8px;
  }
}
</style>
