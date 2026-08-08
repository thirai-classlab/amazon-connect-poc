import { defineConfig, enforceTdd } from '@nizos/probity'

export default defineConfig({
  rules: [
    {
      // TDD 強制対象: Apex / Apex Trigger / LWC(JS) / Lambda 実装コード
      // *-meta.xml 等のメタデータ・設定ファイルは対象外
      files: [
        'salesforce/force-app/**/*.cls',
        'salesforce/force-app/**/*.trigger',
        'salesforce/force-app/**/lwc/**/*.js',
        'aws/lambda/**/*.ts',
        'aws/lambda/**/*.py',
      ],
      rules: [enforceTdd()],
    },
  ],
})
