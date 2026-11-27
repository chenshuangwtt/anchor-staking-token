/** 只有 Promise 真正拒绝且错误符合预期，负例测试才算通过。 */
export async function expectRejects(
  promise: Promise<unknown>,
  expectedError: string,
): Promise<void> {
  if (!expectedError) throw new Error("拒绝测试必须指定预期错误");

  let rejected = false;
  let actualError: unknown;
  try {
    await promise;
  } catch (error) {
    rejected = true;
    actualError = error;
  }

  if (!rejected) {
    throw new Error(`交易实际成功，预期拒绝：${expectedError}`);
  }
  const anchorError = actualError as {
    error?: { errorCode?: { code?: unknown } };
    errorCode?: { code?: unknown };
  } | null;
  const structuredCode = anchorError?.error?.errorCode?.code ?? anchorError?.errorCode?.code;
  const reportedCode =
    typeof structuredCode === "string"
      ? structuredCode
      : /\bError Code:\s*([A-Za-z][A-Za-z0-9_]*)/.exec(String(actualError))?.[1];
  if (reportedCode !== expectedError) {
    throw new Error(
      `拒绝原因不符：预期错误码 ${expectedError}，实际 ${reportedCode ?? String(actualError)}`,
    );
  }
}
